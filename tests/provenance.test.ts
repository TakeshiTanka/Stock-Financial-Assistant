/**
 * Provenance and calculation-lineage tests.
 *
 * Runs against the committed SEC fixtures, so the quality statuses asserted
 * here reflect how real filers actually tagged their statements.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import type { SplitEvent } from "../lib/corporate-actions";
import { buildMetricLineage } from "../lib/lineage";
import {
  METRIC_BY_KEY,
  UNADJUSTED_BASIS,
  computeMetricWithLineage,
  shareBasisOf,
} from "../lib/metrics";
import {
  fromFact,
  fromValue,
  provenanceQualityDescription,
  provenanceQualityLabel,
  resolveQuality,
} from "../lib/provenance";
import { CONCEPT_BY_KEY } from "../lib/sec/concepts";
import { normalizeCompanyFacts, type CompanyFacts } from "../lib/sec/normalize";
import type { FactValue, Financials } from "../lib/types";

const FIXTURE_DIR = path.join(process.cwd(), "tests", "fixtures");

function load(ticker: string): Pick<Financials, "annual" | "quarterly" | "facts"> {
  const raw = JSON.parse(
    fs.readFileSync(path.join(FIXTURE_DIR, `${ticker}.json`), "utf-8"),
  ) as CompanyFacts;
  return normalizeCompanyFacts(raw);
}

const split = (date: string, numerator: number, denominator = 1): SplitEvent => ({
  date,
  numerator,
  denominator,
  factor: numerator / denominator,
  source: "test market data",
});

function dayAfter(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

describe("quality status resolution", () => {
  it("labels market observations without claiming they came from a filing", () => {
    const entry = fromValue("Price", 100, "marketData", {
      formatted: "$100.00",
      asOf: "2026-01-02",
    });
    assert.equal(provenanceQualityLabel(entry), "Market data");
    assert.match(provenanceQualityDescription(entry), /market-data provider/);
    assert.doesNotMatch(provenanceQualityDescription(entry), /filing/);
  });

  it("marks a primary-tag fact as directly reported", () => {
    const concept = CONCEPT_BY_KEY.get("revenue")!;
    const fact: FactValue = { value: 100, tag: concept.tags[0], form: "10-K" };
    const resolved = resolveQuality("revenue", fact);

    assert.equal(resolved.quality, "directReported");
    assert.equal(resolved.rank, 1);
  });

  it("marks a fallback-tag fact as a resolved alias", () => {
    // Wells Fargo reports revenue only under a bank-specific tag, several
    // positions down the candidate list.
    const concept = CONCEPT_BY_KEY.get("revenue")!;
    const aliasTag = concept.tags[concept.tags.length - 1];
    const resolved = resolveQuality("revenue", { value: 100, tag: aliasTag });

    assert.equal(resolved.quality, "resolvedAlias");
    assert.equal(resolved.rank, concept.tags.length);
    assert.ok(/Fallback/.test(resolved.strategy));
  });

  it("marks a computed fact as reconstructed", () => {
    const resolved = resolveQuality("grossProfit", {
      value: 10,
      tag: "revenue − costOfRevenue",
      derived: true,
    });
    assert.equal(resolved.quality, "reconstructed");
    assert.ok(/Computed/.test(resolved.strategy));
  });

  it("marks an absent fact as missing rather than zero", () => {
    const resolved = resolveQuality("revenue", undefined);
    assert.equal(resolved.quality, "missing");
  });
});

describe("provenance from real filings", () => {
  it("carries filing metadata through for a directly reported value", () => {
    const fin = load("AAPL");
    const period = fin.annual.at(-2)!;
    const fact = fin.facts.revenue?.[period.key];

    const entry = fromFact("Revenue", fact, {
      formatted: "$383.29B",
      lineItem: "revenue",
      period,
      periodLabel: `FY${period.fiscalYear}`,
    });

    assert.equal(entry.source, "reported");
    assert.equal(entry.quality, "directReported");
    assert.ok(entry.concept, "expected an XBRL concept");
    assert.ok(entry.accession, "expected an accession number");
    assert.equal(entry.form, "10-K");
    assert.equal(entry.periodEnd, period.end);
    // Revenue is a duration concept, so the reporting window has a start.
    assert.ok(entry.periodStart, "expected a period start for a duration fact");
  });

  it("detects a real alias resolution in a bank filing", () => {
    const fin = load("WFC");
    const period = fin.annual.at(-2)!;
    const entry = fromFact("Revenue", fin.facts.revenue?.[period.key], {
      formatted: "—",
      lineItem: "revenue",
      period,
      periodLabel: `FY${period.fiscalYear}`,
    });

    assert.equal(entry.quality, "resolvedAlias");
    assert.equal(entry.concept, "RevenuesNetOfInterestExpense");
    assert.ok((entry.resolverRank ?? 0) > 1);
  });

  it("detects a reconstructed fourth quarter", () => {
    const fin = load("AAPL");
    const q4 = fin.quarterly.filter((p) => p.fiscalPeriod === "Q4").at(-1);
    assert.ok(q4, "expected a Q4 period");

    const fact = fin.facts.revenue?.[`Q:${q4!.key}`];
    const entry = fromFact("Revenue", fact, {
      formatted: "—",
      lineItem: "revenue",
      period: q4!,
      periodLabel: q4!.key,
    });

    // There is no fourth 10-Q, so Q4 is backed out of the annual total.
    assert.equal(entry.quality, "reconstructed");
    assert.equal(entry.source, "calculated");
    assert.ok(entry.derivation);
  });

  it("builds an EDGAR link when the accession and CIK are known", () => {
    const fin = load("AAPL");
    const period = fin.annual.at(-2)!;
    const entry = fromFact("Revenue", fin.facts.revenue?.[period.key], {
      formatted: "—",
      lineItem: "revenue",
      period,
      cik: "0000320193",
    });
    assert.ok(entry.filingUrl?.startsWith("https://www.sec.gov/Archives/edgar/data/320193/"));
  });

  it("reports a missing value without inventing one", () => {
    const entry = fromFact("Gross Profit", undefined, {
      formatted: "—",
      lineItem: "grossProfit",
    });
    assert.equal(entry.value, null);
    assert.equal(entry.source, "missing");
    assert.equal(entry.quality, "missing");
  });
});

describe("calculation lineage", () => {
  it("records exactly the inputs a metric reads", () => {
    const fin = load("AAPL");
    const period = fin.annual.at(-2)!;
    const metric = METRIC_BY_KEY.get("operatingMargin")!;

    const { value, reads } = computeMetricWithLineage(metric, fin.facts, period.key, null, UNADJUSTED_BASIS);

    assert.ok(value !== null);
    const items = reads.map((r) => r.lineItem).sort();
    assert.deepEqual(items, ["operatingIncome", "revenue"]);
  });

  it("reproduces the metric value from its recorded inputs", () => {
    const fin = load("AAPL");
    const period = fin.annual.at(-2)!;
    const lineage = buildMetricLineage(METRIC_BY_KEY.get("operatingMargin")!, fin.facts, period, null, UNADJUSTED_BASIS);

    const income = lineage.inputs.find((i) => i.lineItem === "operatingIncome")!.value!;
    const revenue = lineage.inputs.find((i) => i.lineItem === "revenue")!.value!;

    // The lineage must actually explain the number, not merely accompany it.
    assert.ok(Math.abs(income / revenue - lineage.value!) < 1e-9);
  });

  it("takes the formula from the metric definition rather than restating it", () => {
    const fin = load("AAPL");
    const period = fin.annual.at(-2)!;
    const metric = METRIC_BY_KEY.get("roe")!;
    const lineage = buildMetricLineage(metric, fin.facts, period, null, UNADJUSTED_BASIS);
    assert.equal(lineage.formula, metric.description);
  });

  it("spans two periods for a year-over-year metric without flagging a mismatch", () => {
    const fin = load("AAPL");
    const periods = fin.annual.slice(-2);
    const lineage = buildMetricLineage(
      METRIC_BY_KEY.get("revenueGrowth")!,
      fin.facts,
      periods[1],
      periods[0],
      UNADJUSTED_BASIS,
    );

    assert.equal(lineage.periods.length, 2);
    // Growth legitimately compares two years, so this is not a mismatch.
    assert.equal(lineage.periodMismatch, false);
  });

  it("names the absent input when a metric could not be computed", () => {
    const fin = load("WFC");
    const period = fin.annual.at(-2)!;
    // Banks report no gross profit. The lineage should say so rather than
    // rendering an empty explanation beside a dash.
    const lineage = buildMetricLineage(METRIC_BY_KEY.get("grossMargin")!, fin.facts, period, null, UNADJUSTED_BASIS);

    assert.equal(lineage.value, null);
    assert.equal(lineage.formatted, "—");

    const gross = lineage.inputs.find((i) => i.lineItem === "grossProfit");
    assert.ok(gross, "the missing input should still be listed");
    assert.equal(gross!.quality, "missing");
    assert.equal(gross!.value, null);
  });

  it("carries per-input provenance into the lineage", () => {
    const fin = load("AAPL");
    const period = fin.annual.at(-2)!;
    const lineage = buildMetricLineage(METRIC_BY_KEY.get("netMargin")!, fin.facts, period, null, UNADJUSTED_BASIS);

    for (const input of lineage.inputs) {
      assert.ok(input.concept, `${input.metric} should carry an XBRL concept`);
      assert.ok(input.period, `${input.metric} should carry a fiscal period`);
      assert.notEqual(input.quality, "missing");
    }
  });

  it("marks a ratio built on a reconstructed input", () => {
    const fin = load("COST");
    const period = fin.annual.at(-2)!;
    // Costco's gross profit is only tagged in one year, so most years have none
    // and the margin is unavailable rather than derived on a different basis.
    const lineage = buildMetricLineage(METRIC_BY_KEY.get("grossMargin")!, fin.facts, period, null, UNADJUSTED_BASIS);
    if (lineage.value !== null) {
      const gross = lineage.inputs.find((i) => i.lineItem === "grossProfit");
      assert.ok(gross);
      assert.ok(["directReported", "reconstructed"].includes(gross!.quality));
    }
  });

  it("traces a split-adjusted share count from the SEC fact to the analytical value", () => {
    const fin = load("AAPL");
    const period = fin.annual.at(-3)!;
    const following = fin.annual.at(-2)!;
    const splits = [split(dayAfter(period.end), 4), split(dayAfter(following.end), 10)];
    const original = fin.facts.sharesDiluted?.[period.key]?.value;

    const lineage = buildMetricLineage(
      METRIC_BY_KEY.get("revenuePerShare")!,
      fin.facts,
      period,
      null,
      shareBasisOf(fin, splits),
    );
    const shares = lineage.inputs.find((input) => input.lineItem === "sharesDiluted")!;
    const adjustment = shares.splitAdjustment!;

    assert.ok(shares.concept, "the resolved XBRL concept is preserved");
    assert.ok(shares.form, "the source form is preserved");
    assert.ok(shares.accession, "the source accession is preserved");
    assert.ok(shares.filed, "the filing date is preserved");
    assert.equal(adjustment.operation, "multiply");
    assert.equal(adjustment.reportedValue, original);
    assert.equal(adjustment.factor, 40);
    assert.equal(adjustment.adjustedValue, original! * 40);
    assert.equal(adjustment.splits.length, 2);
    assert.equal(adjustment.splits[0].source, "test market data");

    const revenue = lineage.inputs.find((input) => input.lineItem === "revenue")!.value!;
    assert.ok(Math.abs(lineage.value! - revenue / adjustment.adjustedValue!) < 1e-9);
    assert.equal(fin.facts.sharesDiluted?.[period.key]?.value, original, "the SEC fact stays raw");
  });

  it("traces the inverse adjustment used by a reported per-share input", () => {
    const fin = load("AAPL");
    const periods = fin.annual.slice(-2);
    const splitEvent = split(dayAfter(periods[0].end), 4);

    const lineage = buildMetricLineage(
      METRIC_BY_KEY.get("epsGrowth")!,
      fin.facts,
      periods[1],
      periods[0],
      shareBasisOf(fin, [splitEvent]),
    );
    const priorEps = lineage.inputs.find(
      (input) => input.lineItem === "epsDiluted" && input.period === `FY${periods[0].fiscalYear}`,
    )!;
    const adjustment = priorEps.splitAdjustment!;

    assert.equal(adjustment.operation, "divide");
    assert.equal(adjustment.factor, 4);
    assert.equal(adjustment.adjustedValue, adjustment.reportedValue! / 4);
    assert.deepEqual(adjustment.splits, [splitEvent]);
  });
});

describe("non-filing sources", () => {
  it("labels market data and user input distinctly", () => {
    const price = fromValue("Stock price", 305.29, "marketData", {
      formatted: "$305.29",
      unit: "perShare",
      asOf: "2026-08-14",
    });
    assert.equal(price.source, "marketData");
    assert.equal(price.periodEnd, "2026-08-14");

    const wacc = fromValue("WACC", 0.09, "userEntered", { formatted: "9.00%", unit: "percent" });
    assert.equal(wacc.source, "userEntered");
  });

  it("downgrades a null to missing regardless of the source claimed", () => {
    const entry = fromValue("Beta", null, "marketData", { formatted: "—", unit: "ratio" });
    assert.equal(entry.source, "missing");
    assert.equal(entry.quality, "missing");
  });
});
