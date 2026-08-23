/**
 * The data-to-UI boundary.
 *
 * The engine has unit coverage; this file covers the seam where a correct
 * number can still be presented wrongly. The failures it guards against are
 * ones a reader would act on: a missing value rendered as $0, a DCF refusing to
 * run and showing an internal property name, a scenario that quietly shares
 * state with another.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { latestBalanceSheet } from "../lib/balance-sheet";
import {
  formatCompact,
  formatCurrency,
  formatLineItem,
  formatMetric,
  formatPercent,
  formatRatio,
} from "../lib/format";
import { buildMetricLineage } from "../lib/lineage";
import {
  METRIC_BY_KEY,
  UNADJUSTED_BASIS,
  computeMetricSeries,
  filerReportsDebt,
  resolveNetDebt,
} from "../lib/metrics";
import { QUALITY_LABELS, QUALITY_MARKS, resolveQuality } from "../lib/provenance";
import { normalizeCompanyFacts, type CompanyFacts } from "../lib/sec/normalize";
import { runDcf } from "../lib/valuation/dcf";
import { buildAnchor } from "../lib/valuation/inputs";
import { buildScenarios } from "../lib/valuation/scenarios";
import type { YearAssumptions } from "../lib/valuation/types";
import type { FactTable, Financials, LineItemKey } from "../lib/types";

/** One year of forecast drivers, the shape `buildScenarios` expands. */
const DRIVERS: YearAssumptions = {
  revenueGrowth: 0.1,
  operatingMargin: 0.2,
  taxRate: 0.21,
  daPctRevenue: 0.04,
  capexPctRevenue: 0.05,
  nwcPctRevenueChange: 0.02,
};

const FIXTURE_DIR = path.join(process.cwd(), "tests", "fixtures");

function load(ticker: string): Financials {
  const raw = JSON.parse(
    fs.readFileSync(path.join(FIXTURE_DIR, `${ticker}.json`), "utf-8"),
  ) as CompanyFacts;
  const { annual, quarterly, facts } = normalizeCompanyFacts(raw);
  return {
    profile: { cik: "0000320193", ticker, name: ticker },
    annual,
    quarterly,
    facts,
    fetchedAt: "",
  };
}

const debtContext = (facts: FactTable, period: string) => ({
  get: (key: LineItemKey) => facts[key]?.[period]?.value ?? null,
  filerReportsDebt: filerReportsDebt(facts),
});

// ------------------------------------------------------------ TEST 1: states

describe("value states render distinguishably", () => {
  it("never renders a missing value as zero", () => {
    // Every formatter, across every unit it supports.
    const formatters: Array<[string, (v: number | null) => string]> = [
      ["formatCurrency", formatCurrency],
      ["formatCompact", formatCompact],
      ["formatPercent", formatPercent],
      ["formatRatio", formatRatio],
      ["formatLineItem/USD", (v) => formatLineItem(v, "USD")],
      ["formatLineItem/shares", (v) => formatLineItem(v, "shares")],
      ["formatLineItem/perShare", (v) => formatLineItem(v, "USD/shares")],
      ["metric/currency", (v) => formatMetric(v, "currency")],
      ["metric/percent", (v) => formatMetric(v, "percent")],
      ["metric/ratio", (v) => formatMetric(v, "ratio")],
      ["metric/perShare", (v) => formatMetric(v, "perShare")],
      ["metric/multiple", (v) => formatMetric(v, "multiple")],
    ];

    for (const [name, format] of formatters) {
      const missing = format(null);
      const zero = format(0);
      assert.notEqual(missing, zero, `${name}: missing and zero render identically`);
      assert.ok(
        !/\d/.test(missing),
        `${name}: a missing value must not contain a digit, got "${missing}"`,
      );
      assert.ok(/0/.test(zero), `${name}: a reported zero should show a zero, got "${zero}"`);
    }
  });

  it("renders undefined the same as null, not as zero", () => {
    assert.equal(formatCurrency(undefined), formatCurrency(null));
    assert.notEqual(formatCurrency(undefined), formatCurrency(0));
  });

  it("gives each quality status a distinct label", () => {
    const labels = Object.values(QUALITY_LABELS);
    assert.equal(new Set(labels).size, labels.length, "quality labels must be distinguishable");
  });

  it("marks a reported zero and a missing value differently", () => {
    assert.notEqual(QUALITY_MARKS.knownZero, QUALITY_MARKS.missing);
    assert.equal(QUALITY_MARKS.directReported, "", "the ordinary case carries no glyph");
  });

  it("classifies a present fact as reported and an absent one as missing", () => {
    const fin = load("AAPL");
    const period = fin.annual.at(-1)!.key;

    const present = resolveQuality("revenue", fin.facts.revenue?.[period]);
    assert.notEqual(present.quality, "missing");
    assert.ok(present.strategy.length > 0);

    const absent = resolveQuality("revenue", undefined);
    assert.equal(absent.quality, "missing");
  });

  it("marks a computed subtotal as reconstructed rather than reported", () => {
    const derived = resolveQuality("grossProfit", {
      value: 1,
      tag: "revenue − costOfRevenue",
      derived: true,
    });
    assert.equal(derived.quality, "reconstructed");
  });
});

// ----------------------------------------------------------- TEST 2: net debt

describe("net debt stays canonical across surfaces", () => {
  const TICKERS = ["AAPL", "COST", "JNJ", "NVDA", "PLD", "TGT", "WFC"];

  it("agrees between the ratio series and the balance-sheet snapshot", () => {
    for (const ticker of TICKERS) {
      const fin = load(ticker);
      const snapshot = latestBalanceSheet(fin);
      if (!snapshot) continue;

      const key = snapshot.form === "10-K" ? snapshot.periodKey : `Q:${snapshot.periodKey}`;
      const viaMetric = resolveNetDebt(debtContext(fin.facts, key));

      if (snapshot.debtAsOf === snapshot.asOf) {
        assert.equal(viaMetric.netDebt, snapshot.netDebt, `${ticker}: surfaces disagree`);
        assert.equal(viaMetric.status, snapshot.debtStatus, `${ticker}: status disagrees`);
      }
    }
  });

  it("matches the netDebt metric series exactly", () => {
    for (const ticker of TICKERS) {
      const fin = load(ticker);
      const periods = fin.annual.map((p) => p.key);
      const series = computeMetricSeries(
        METRIC_BY_KEY.get("netDebt")!,
        fin.facts,
        periods,
        UNADJUSTED_BASIS,
      );

      periods.forEach((period, i) => {
        const direct = resolveNetDebt(debtContext(fin.facts, period)).netDebt;
        assert.equal(series[i], direct, `${ticker} ${period}: metric and resolver disagree`);
      });
    }
  });

  it("resolves a net-cash issuer to a negative figure", () => {
    // Strip debt from a filer with cash and a complete balance sheet.
    const fin = load("AAPL");
    const period = fin.annual.at(-1)!.key;
    const netCash: FactTable = {
      ...fin.facts,
      totalDebt: undefined,
      shortTermDebt: undefined,
      longTermDebt: undefined,
    };

    const resolved = resolveNetDebt(debtContext(netCash, period));
    assert.equal(resolved.status, "knownZero");
    assert.ok(resolved.netDebt !== null && resolved.netDebt < 0);
  });

  it("resolves a leveraged issuer to a positive figure", () => {
    const fin = load("TGT");
    const period = fin.annual.at(-1)!.key;
    const resolved = resolveNetDebt(debtContext(fin.facts, period));
    assert.equal(resolved.status, "reported");
    assert.ok(resolved.totalDebt !== null && resolved.totalDebt > 0);
  });

  it("withholds net debt when debt is unresolvable", () => {
    const fin = load("AAPL");
    const period = fin.annual.at(-1)!.key;
    const opaque: FactTable = {
      ...fin.facts,
      totalDebt: undefined,
      shortTermDebt: undefined,
      longTermDebt: undefined,
      totalAssets: undefined,
      totalLiabilities: undefined,
    };

    const resolved = resolveNetDebt(debtContext(opaque, period));
    assert.equal(resolved.status, "missing");
    assert.equal(resolved.netDebt, null);
  });

  it("never treats missing cash as zero", () => {
    // The specific regression: `cash ?? 0` overstated net debt by the entire
    // cash balance with nothing on screen to say so.
    const fin = load("AAPL");
    const period = fin.annual.at(-1)!.key;
    const noCash: FactTable = {
      ...fin.facts,
      cashAndEquivalents: undefined,
      shortTermInvestments: undefined,
    };

    const resolved = resolveNetDebt(debtContext(noCash, period));
    assert.equal(resolved.cash, null);
    assert.equal(resolved.netDebt, null);
    assert.notEqual(resolved.netDebt, resolved.totalDebt);
  });

  it("withholds leverage ratios built on unresolvable debt", () => {
    const fin = load("AAPL");
    const periods = fin.annual.map((p) => p.key);
    const opaque: FactTable = {
      ...fin.facts,
      totalDebt: undefined,
      shortTermDebt: undefined,
      longTermDebt: undefined,
      totalAssets: undefined,
      totalLiabilities: undefined,
    };

    for (const key of ["debtToEquity", "roic"]) {
      const series = computeMetricSeries(
        METRIC_BY_KEY.get(key)!,
        opaque,
        periods,
        UNADJUSTED_BASIS,
      );
      assert.ok(
        series.every((v) => v === null),
        `${key} must withhold rather than use a partial denominator`,
      );
    }
  });
});

// ------------------------------------------------------- TEST 4: provenance

describe("provenance maps a displayed number to its filing", () => {
  it("carries form, filing date, accession, concept and period for a reported value", () => {
    const fin = load("AAPL");
    const period = fin.annual.at(-1)!;
    const fact = fin.facts.revenue?.[period.key];
    assert.ok(fact, "fixture should report revenue");

    // Everything the panel shows has to come from the fact itself.
    assert.ok(fact.form, "form");
    assert.ok(fact.filed, "filing date");
    assert.ok(fact.accession, "accession");
    assert.ok(fact.tag, "XBRL concept");
    assert.match(fact.accession!, /^\d{10}-\d{2}-\d{6}$/, "accession format");
    assert.match(fact.filed!, /^\d{4}-\d{2}-\d{2}$/, "filing date format");
  });

  it("keeps lineage for a calculated value, naming every input", () => {
    const fin = load("AAPL");
    const periods = fin.annual.slice(-2);
    const lineage = buildMetricLineage(
      METRIC_BY_KEY.get("grossMargin")!,
      fin.facts,
      periods[1],
      periods[0],
      UNADJUSTED_BASIS,
      { cik: fin.profile.cik },
    );

    assert.ok(lineage.value !== null);
    assert.ok(lineage.formula.length > 0, "the formula is stated");
    assert.equal(lineage.inputs.length, 2, "gross profit and revenue");
    for (const input of lineage.inputs) {
      assert.ok(input.concept, "each input names its XBRL concept");
      assert.ok(input.period, "each input names its period");
      assert.ok(input.filingUrl?.startsWith("https://www.sec.gov/"), "each links to EDGAR");
    }
  });

  it("explains a metric that could not be computed by naming the absent input", () => {
    const fin = load("AAPL");
    const period = fin.annual.at(-1)!;
    const stripped: FactTable = { ...fin.facts, grossProfit: undefined };

    const lineage = buildMetricLineage(
      METRIC_BY_KEY.get("grossMargin")!,
      stripped,
      period,
      null,
      UNADJUSTED_BASIS,
    );

    assert.equal(lineage.value, null);
    const missing = lineage.inputs.find((i) => i.value === null);
    assert.ok(missing, "the absent input is still listed");
    assert.equal(missing.quality, "missing");
  });

  it("flags a year-over-year metric as spanning two periods without calling it a mismatch", () => {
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
    assert.equal(lineage.periodMismatch, false);
  });
});

// -------------------------------------------------- TEST 5: DCF error states

describe("a DCF that cannot run says so in plain language", () => {
  /**
   * A company whose filings carry nothing the model needs.
   *
   * Built through `buildAnchor` rather than by hand so the test exercises the
   * shape the application actually produces — an anchor assembled from an empty
   * fact table, not an invented object that could drift from the real one.
   */
  const anchor = buildAnchor({
    financials: {
      profile: { cik: "0", ticker: "TEST", name: "Test Company" },
      annual: [{ key: "2025", fiscalYear: 2025, fiscalPeriod: "FY", end: "2025-12-31" }],
      quarterly: [],
      facts: {},
      fetchedAt: "",
    },
    prices: null,
    marketCap: null,
    enterpriseValue: null,
    latestAnnual: "2025",
    balanceSheet: null,
  });

  const assumptions = buildScenarios(DRIVERS).base.assumptions;

  it("returns a failure the caller cannot mistake for a result", () => {
    const outcome = runDcf(anchor, assumptions);
    assert.equal(outcome.ok, false);
    // A discriminated union: there is no value to read on the failure branch.
    assert.ok(!("value" in outcome && outcome.ok));
  });

  it("describes every missing input in plain language", () => {
    const outcome = runDcf(anchor, assumptions);
    if (outcome.ok) throw new Error("expected failure");

    assert.ok(outcome.missing.length > 0, "a failure must say what was missing");

    for (const item of outcome.missing) {
      // `label` and `reason` are the only strings the panel shows by default;
      // `field` and `lineItem` are identifiers the UI keeps behind an explicit
      // "View diagnostics" disclosure, where a concept name is the answer.
      for (const [name, text] of [
        ["label", item.label],
        ["reason", item.reason],
      ] as const) {
        assert.ok(text && text.length > 0, `${item.field}: ${name} is empty`);
        assert.ok(
          !/[a-z][A-Z]/.test(text),
          `${item.field}: ${name} contains a camelCase identifier — "${text}"`,
        );
        assert.ok(!/\bat \w+ \(.*\.ts:\d+/.test(text), `${item.field}: ${name} leaked a stack frame`);
        assert.ok(
          !/\b(undefined|null|NaN|Infinity)\b/.test(text),
          `${item.field}: ${name} leaked a runtime value — "${text}"`,
        );
        assert.ok(/[.!]$/.test(text.trim()) || name === "label", `${item.field}: ${name} is not a sentence`);
      }
    }
  });

  it("explains the base year in words rather than by field name", () => {
    const outcome = runDcf(anchor, assumptions);
    if (outcome.ok) throw new Error("expected failure");

    const revenue = outcome.missing.find((m) => m.field === "baseRevenue");
    assert.ok(revenue, "an empty fact table should fail on revenue");
    assert.match(revenue.reason, /revenue/i);
    assert.doesNotMatch(revenue.reason, /baseRevenue/);
  });

  it("warns about company type without blaming the data", () => {
    const outcome = runDcf(anchor, assumptions);
    if (outcome.ok) throw new Error("expected failure");

    for (const warning of outcome.warnings) {
      assert.ok(warning.message.length > 0);
      assert.ok(!/[a-z][A-Z]/.test(warning.message), `warning leaked an identifier: ${warning.message}`);
    }
  });
});

// ------------------------------------------- TEST 6: scenario independence

describe("scenarios stay independent", () => {
  it("gives bear, base and bull separate assumption objects", () => {
    const scenarios = buildScenarios(DRIVERS);
    const three = [scenarios.bear, scenarios.base, scenarios.bull];

    // Distinct identities all the way down. A shared `years` array, or shared
    // year objects inside it, would let editing one scenario move the others.
    for (let i = 0; i < three.length; i++) {
      for (let j = i + 1; j < three.length; j++) {
        assert.notEqual(three[i].assumptions, three[j].assumptions);
        assert.notEqual(
          three[i].assumptions.years,
          three[j].assumptions.years,
          "year arrays must not be shared",
        );
        assert.notEqual(
          three[i].assumptions.years[0],
          three[j].assumptions.years[0],
          "year objects must not be shared",
        );
      }
    }
  });

  it("does not propagate a mutation from one scenario to another", () => {
    const scenarios = buildScenarios(DRIVERS);
    const bullBefore = scenarios.bull.assumptions.years.map((y) => y.revenueGrowth);
    const baseBefore = scenarios.base.assumptions.years.map((y) => y.revenueGrowth);

    scenarios.bear.assumptions.years[0].revenueGrowth = -0.99;
    scenarios.bear.assumptions.wacc = 0.5;

    assert.deepEqual(
      scenarios.bull.assumptions.years.map((y) => y.revenueGrowth),
      bullBefore,
    );
    assert.deepEqual(
      scenarios.base.assumptions.years.map((y) => y.revenueGrowth),
      baseBefore,
    );
    assert.notEqual(scenarios.base.assumptions.wacc, 0.5);
  });

  it("does not alias the caller's drivers", () => {
    const input: YearAssumptions = { ...DRIVERS };
    const scenarios = buildScenarios(input);
    scenarios.bear.assumptions.years[0].revenueGrowth = -0.5;
    scenarios.bull.assumptions.years[0].operatingMargin = 0.99;
    assert.equal(input.revenueGrowth, 0.1, "the source drivers must not move");
    assert.equal(input.operatingMargin, 0.2);
  });

  it("orders the scenarios bear <= base <= bull on growth", () => {
    const scenarios = buildScenarios(DRIVERS);
    const first = (s: { assumptions: { years: YearAssumptions[] } }) =>
      s.assumptions.years[0].revenueGrowth;
    assert.ok(first(scenarios.bear) <= first(scenarios.base));
    assert.ok(first(scenarios.base) <= first(scenarios.bull));
  });
});
