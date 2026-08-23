/**
 * Capital allocation and share-count history.
 *
 * These test the resolver at the boundary the UI consumes, because that is
 * where the mistakes are: a missing line rendered as $0, a debt total counted
 * twice, a weighted average quoted where a period-end count belongs.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  CAPITAL_USES,
  buildBuybackHistory,
  buildCapitalAllocation,
  buildShareCountHistory,
} from "../lib/capital-allocation";
import type { SplitEvent } from "../lib/corporate-actions";
import { normalizeCompanyFacts, type CompanyFacts } from "../lib/sec/normalize";
import type { FactTable, Financials } from "../lib/types";

const FIXTURE_DIR = path.join(process.cwd(), "tests", "fixtures");

function load(ticker: string): Financials {
  const raw = JSON.parse(
    fs.readFileSync(path.join(FIXTURE_DIR, `${ticker}.json`), "utf-8"),
  ) as CompanyFacts;
  const { annual, quarterly, facts } = normalizeCompanyFacts(raw);
  return {
    profile: { cik: "0000000000", ticker, name: ticker },
    annual,
    quarterly,
    facts,
    fetchedAt: "",
  };
}

/** A company with an arbitrary fact table, for cases no fixture exhibits. */
function synthetic(facts: FactTable, years = [2023, 2024, 2025]): Financials {
  return {
    profile: { cik: "0", ticker: "TEST", name: "Test" },
    annual: years.map((year) => ({
      key: String(year),
      fiscalYear: year,
      fiscalPeriod: "FY",
      end: `${year}-12-31`,
    })),
    quarterly: [],
    facts,
    fetchedAt: "",
  };
}

const value = (v: number) => ({ value: v, tag: "Test" });

describe("missing is never zero", () => {
  it("returns null for a use the filer does not report", () => {
    const allocation = buildCapitalAllocation(load("AAPL"), { marketCap: 3e12 });
    for (const use of allocation.unreported) {
      for (const year of allocation.years) {
        assert.equal(year.uses[use], null, `${use} should be null, not 0`);
      }
    }
  });

  it("distinguishes a reported zero from an absent line", () => {
    const fin = synthetic({
      buybacks: { "2024": value(0) },
      dividendsPaid: { "2024": value(5_000_000) },
    });
    const [year] = buildCapitalAllocation(fin, { marketCap: 1e9 }).years.filter(
      (y) => y.fiscalYear === 2024,
    );

    // A filer that tagged zero repurchases said something; one that tagged
    // nothing did not.
    assert.equal(year.uses.buybacks, 0);
    assert.equal(year.uses.acquisitions, null);
    assert.notEqual(year.uses.buybacks, year.uses.acquisitions);
  });

  it("returns capital return from the components that exist, not from zero", () => {
    const dividendsOnly = synthetic({ dividendsPaid: { "2024": value(1_000) } });
    const neither = synthetic({ revenue: { "2024": value(50_000) } });

    const withDividends = buildCapitalAllocation(dividendsOnly, { marketCap: 1e6 }).years.find(
      (y) => y.fiscalYear === 2024,
    )!;
    const without = buildCapitalAllocation(neither, { marketCap: 1e6 }).years.find(
      (y) => y.fiscalYear === 2024,
    )!;

    assert.equal(withDividends.capitalReturn, 1_000, "a dividend payer returns its dividend");
    assert.equal(without.capitalReturn, null, "no components reported means unknown, not zero");
  });

  it("withholds a yield when market cap is unavailable", () => {
    const fin = synthetic({ buybacks: { "2024": value(1_000) } });
    const year = buildCapitalAllocation(fin, { marketCap: null }).years.find(
      (y) => y.fiscalYear === 2024,
    )!;
    assert.equal(year.buybackYield, null);
    assert.equal(year.capitalReturnYield, null);
  });
});

describe("debt is combined without double counting", () => {
  it("sums the two maturity buckets when both are reported", () => {
    const fin = synthetic({
      debtIssuedLongTerm: { "2024": value(15_700) },
      debtIssuedShortTerm: { "2024": value(9_300) },
      debtIssuedAggregate: { "2024": value(99_999) },
    });
    const year = buildCapitalAllocation(fin, {}).years.find((y) => y.fiscalYear === 2024)!;

    // The aggregate overlaps the buckets, so it must be ignored when they exist.
    assert.equal(year.uses.debtIssued, 25_000);
  });

  it("falls back to the aggregate only when neither bucket reports", () => {
    const fin = synthetic({ debtRepaidAggregate: { "2024": value(3_100) } });
    const year = buildCapitalAllocation(fin, {}).years.find((y) => y.fiscalYear === 2024)!;
    assert.equal(year.uses.debtRepaid, 3_100);
  });

  it("uses one bucket alone rather than reaching for the aggregate", () => {
    const fin = synthetic({
      debtRepaidLongTerm: { "2024": value(5_000) },
      debtRepaidAggregate: { "2024": value(50_000) },
    });
    const year = buildCapitalAllocation(fin, {}).years.find((y) => y.fiscalYear === 2024)!;
    assert.equal(year.uses.debtRepaid, 5_000, "a stale aggregate must not override a live bucket");
  });

  it("reports unknown when no debt line exists at all", () => {
    const fin = synthetic({ revenue: { "2024": value(1_000) } });
    const year = buildCapitalAllocation(fin, {}).years.find((y) => y.fiscalYear === 2024)!;
    assert.equal(year.uses.debtIssued, null);
    assert.equal(year.uses.debtRepaid, null);
  });
});

describe("capital return covers shareholders only", () => {
  it("excludes capex, acquisitions and debt repayment", () => {
    const fin = synthetic({
      buybacks: { "2024": value(100) },
      dividendsPaid: { "2024": value(50) },
      capex: { "2024": value(900) },
      acquisitions: { "2024": value(700) },
      debtRepaidLongTerm: { "2024": value(400) },
    });
    const year = buildCapitalAllocation(fin, { marketCap: 10_000 }).years.find(
      (y) => y.fiscalYear === 2024,
    )!;

    // Only the two shareholder-facing lines. Including debt repayment would let
    // a deleveraging company that returned nothing look generous.
    assert.equal(year.capitalReturn, 150);
    assert.equal(year.capitalReturnYield, 150 / 10_000);
  });
});

describe("capex intensity stays within one fiscal year", () => {
  it("divides a year's capex by the same year's revenue", () => {
    const fin = synthetic({
      capex: { "2024": value(200), "2025": value(400) },
      revenue: { "2024": value(1_000), "2025": value(1_600) },
    });
    const years = buildCapitalAllocation(fin, {}).years;
    assert.equal(years.find((y) => y.fiscalYear === 2024)!.capexToRevenue, 0.2);
    assert.equal(years.find((y) => y.fiscalYear === 2025)!.capexToRevenue, 0.25);
  });

  it("withholds the ratio when revenue is zero or absent", () => {
    const fin = synthetic({ capex: { "2024": value(200) }, revenue: { "2024": value(0) } });
    assert.equal(
      buildCapitalAllocation(fin, {}).years.find((y) => y.fiscalYear === 2024)!.capexToRevenue,
      null,
    );
  });
});

describe("share measures are kept distinct", () => {
  const fin = load("AAPL");

  it("does not conflate weighted averages with the period-end count", () => {
    const history = buildShareCountHistory(fin, [], {});
    const year = history.years.at(-1)!;

    // Apple reports all three and they genuinely differ; a resolver that
    // collapsed them into one "shares" number would hide that.
    const distinct = new Set(
      [year.reported.sharesBasic, year.reported.sharesDiluted, year.reported.sharesOutstanding]
        .filter((v): v is number => v !== null)
        .map((v) => Math.round(v)),
    );
    assert.ok(distinct.size > 1, "basic, diluted and outstanding should not all be identical");
    assert.ok(
      year.reported.sharesDiluted! >= year.reported.sharesBasic!,
      "diluted must be at least basic",
    );
  });

  it("adjusts every measure onto the same basis", () => {
    const splits: SplitEvent[] = [
      { date: "2099-01-01", numerator: 2, denominator: 1, factor: 2, source: "test" },
    ];
    const history = buildShareCountHistory(fin, splits, {});
    for (const year of history.years) {
      assert.equal(year.splitFactor, 2);
      for (const measure of ["sharesBasic", "sharesDiluted", "sharesOutstanding"] as const) {
        if (year.reported[measure] === null) {
          assert.equal(year.adjusted[measure], null, "missing must not become a number");
        } else {
          assert.equal(year.adjusted[measure], year.reported[measure]! * 2);
        }
      }
    }
  });

  it("keeps the reported series exactly as filed", () => {
    const before = JSON.stringify(fin.facts.sharesDiluted);
    buildShareCountHistory(fin, [{ date: "2099-01-01", numerator: 7, denominator: 1, factor: 7, source: "t" }], {});
    assert.equal(JSON.stringify(fin.facts.sharesDiluted), before);
  });

  it("distinguishes unavailable split history from no splits", () => {
    assert.equal(buildShareCountHistory(fin, null, {}).splitsKnown, false);
    assert.equal(buildShareCountHistory(fin, [], {}).splitsKnown, true);
    assert.equal(buildShareCountHistory(fin, [], {}).splitAdjusted, false);
  });
});

describe("share count changes are exact", () => {
  it("computes 1, 3 and 5 year changes from unrounded values", () => {
    const years = [2021, 2022, 2023, 2024, 2025, 2026];
    const counts = [1.28e9, 1.25e9, 1.21e9, 1.18e9, 1.15e9, 1.1e9];
    const fin = synthetic(
      { sharesDiluted: Object.fromEntries(years.map((y, i) => [String(y), value(counts[i])])) },
      years,
    );

    const { changes } = buildShareCountHistory(fin, [], {});
    const byWindow = new Map(changes.map((c) => [c.years, c]));

    // Latest is index 5. 1Y compares index 4, 3Y index 2, 5Y index 0.
    assert.ok(Math.abs(byWindow.get(1)!.change! - (1.1 / 1.15 - 1)) < 1e-12);
    assert.ok(Math.abs(byWindow.get(3)!.change! - (1.1 / 1.21 - 1)) < 1e-12);
    assert.ok(Math.abs(byWindow.get(5)!.change! - (1.1 / 1.28 - 1)) < 1e-12);
  });

  it("returns null rather than a shortened window when history is too short", () => {
    const years = [2024, 2025];
    const fin = synthetic(
      { sharesDiluted: { "2024": value(1e9), "2025": value(0.9e9) } },
      years,
    );
    const byWindow = new Map(buildShareCountHistory(fin, [], {}).changes.map((c) => [c.years, c]));

    assert.ok(byWindow.get(1)!.change !== null, "one year of history supports a 1Y change");
    assert.equal(byWindow.get(3)!.change, null, "a 3Y change must not be computed from 1 year");
    assert.equal(byWindow.get(5)!.change, null);
  });

  it("keeps reported and split-adjusted change windows distinct", () => {
    const years = [2023, 2024, 2025];
    const fin = synthetic(
      { sharesDiluted: { "2023": value(100), "2024": value(90), "2025": value(160) } },
      years,
    );
    const history = buildShareCountHistory(fin, [{
      date: "2025-06-01",
      numerator: 2,
      denominator: 1,
      factor: 2,
      source: "test",
    }], {});

    assert.ok(Math.abs(history.changes[0].change! - (160 / 180 - 1)) < 1e-12);
    assert.ok(Math.abs(history.reportedChanges[0].change! - (160 / 90 - 1)) < 1e-12);
  });
});

describe("buyback history pairs spend with the adjusted count", () => {
  it("aligns the two series by fiscal year and states each independently", () => {
    const fin = load("AAPL");
    const allocation = buildCapitalAllocation(fin, { marketCap: 3e12 });
    const shares = buildShareCountHistory(fin, [], {});
    const paired = buildBuybackHistory(allocation, shares);

    assert.equal(paired.length, allocation.years.length);
    for (const year of paired) {
      const source = allocation.years.find((y) => y.fiscalYear === year.fiscalYear)!;
      assert.equal(year.spend, source.uses.buybacks);
      const count = shares.years.find((y) => y.fiscalYear === year.fiscalYear);
      assert.equal(year.dilutedShares, count ? count.adjusted.sharesDiluted : null);
    }
  });

  it("leaves a year unpaired rather than filling in a missing side", () => {
    const fin = synthetic({ buybacks: { "2024": value(500) } });
    const paired = buildBuybackHistory(
      buildCapitalAllocation(fin, {}),
      buildShareCountHistory(fin, [], {}),
    );
    const year = paired.find((y) => y.fiscalYear === 2024)!;
    assert.equal(year.spend, 500);
    assert.equal(year.dilutedShares, null, "an absent share count must not become zero");
  });
});

describe("every use is covered across sectors", () => {
  it("never produces a NaN or Infinity", () => {
    for (const ticker of ["AAPL", "COST", "JNJ", "NVDA", "PLD", "TGT", "WFC"]) {
      const fin = load(ticker);
      const allocation = buildCapitalAllocation(fin, { marketCap: 1e11 });
      for (const year of allocation.years) {
        for (const use of CAPITAL_USES) {
          const v = year.uses[use];
          assert.ok(v === null || Number.isFinite(v), `${ticker} ${use} = ${v}`);
        }
        for (const derived of [year.capexToRevenue, year.buybackYield, year.capitalReturnYield]) {
          assert.ok(derived === null || Number.isFinite(derived), `${ticker} derived = ${derived}`);
        }
      }
    }
  });
});
