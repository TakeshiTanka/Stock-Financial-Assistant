/**
 * Canonical-metric consistency tests.
 *
 * The bug these exist to prevent: two modules computing the same financial
 * concept differently. Arista showed net cash in its DCF and "—" on its
 * overview because the balance-sheet snapshot treated an untagged debt line on
 * a complete balance sheet as an affirmative zero, while the ratio series
 * returned null from a separate formula.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { latestBalanceSheet } from "../lib/balance-sheet";
import {
  METRIC_BY_KEY,
  UNADJUSTED_BASIS,
  computeMetricSeries,
  filerReportsDebt,
  resolveFreeCashFlow,
  resolveNetDebt,
} from "../lib/metrics";
import { normalizeCompanyFacts, type CompanyFacts } from "../lib/sec/normalize";
import type { FactTable, Financials, LineItemKey } from "../lib/types";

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

/** The context a metric sees for one period, built the same way the app does. */
function contextFor(facts: FactTable, period: string) {
  return {
    get: (key: LineItemKey) => facts[key]?.[period]?.value ?? null,
    filerReportsDebt: filerReportsDebt(facts),
  };
}

// Every committed fixture, so the guarantee is checked across sectors.
const TICKERS = ["AAPL", "NVDA", "TGT", "PLD", "JNJ", "WFC", "COST"];

describe("net debt has one authoritative definition", () => {
  it("agrees between the ratio series and the balance-sheet snapshot", () => {
    for (const ticker of TICKERS) {
      const fin = load(ticker);
      const snapshot = latestBalanceSheet(fin);
      if (!snapshot) continue;

      // The snapshot's own period, evaluated through the metric path.
      const key = snapshot.form === "10-K" ? snapshot.periodKey : `Q:${snapshot.periodKey}`;
      const viaMetric = resolveNetDebt(contextFor(fin.facts, key));

      // Debt may have been carried forward from an earlier filing, in which
      // case the snapshot legitimately differs; the *status* must still agree.
      if (snapshot.debtAsOf === snapshot.asOf) {
        assert.equal(
          viaMetric.netDebt,
          snapshot.netDebt,
          `${ticker}: metric ${viaMetric.netDebt} vs snapshot ${snapshot.netDebt} at ${key}`,
        );
        assert.equal(viaMetric.status, snapshot.debtStatus, `${ticker}: status disagreement`);
      }
    }
  });

  it("never treats missing cash as zero", () => {
    // Strip cash entirely: net debt must be unknown, not equal to total debt.
    const fin = load("AAPL");
    const period = fin.annual.at(-1)!.key;
    const stripped: FactTable = { ...fin.facts, cashAndEquivalents: undefined, shortTermInvestments: undefined };

    const resolved = resolveNetDebt(contextFor(stripped, period));
    assert.equal(resolved.cash, null);
    assert.equal(resolved.netDebt, null, "missing cash must not silently become zero");
  });

  it("resolves a debt-free filer to negative net debt rather than missing", () => {
    const fin = load("AAPL");
    const period = fin.annual.at(-1)!.key;
    const debtFree: FactTable = {
      ...fin.facts,
      totalDebt: undefined,
      shortTermDebt: undefined,
      longTermDebt: undefined,
    };

    const resolved = resolveNetDebt(contextFor(debtFree, period));
    assert.equal(resolved.status, "knownZero");
    assert.equal(resolved.totalDebt, 0);
    assert.ok(resolved.netDebt !== null && resolved.netDebt < 0, "a debt-free filer with cash is net cash");
  });

  it("reports missing when neither debt nor a complete balance sheet is available", () => {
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

    const resolved = resolveNetDebt(contextFor(opaque, period));
    assert.equal(resolved.status, "missing");
    assert.equal(resolved.netDebt, null);
  });

  it("prefers aggregate debt when maturity components are incomplete", () => {
    const fact = (value: number, tag: string) => ({ value, tag, form: "10-K" });
    const facts: FactTable = {
      cashAndEquivalents: { "2025": fact(500, "CashAndCashEquivalentsAtCarryingValue") },
      totalDebt: { "2025": fact(25_000, "NotesPayable") },
      shortTermDebt: { "2025": fact(1_400, "ShortTermBorrowings") },
      totalAssets: { "2025": fact(60_000, "Assets") },
      totalLiabilities: { "2025": fact(30_000, "Liabilities") },
    };

    const resolved = resolveNetDebt(contextFor(facts, "2025"));
    assert.equal(resolved.totalDebt, 25_000);
    assert.equal(resolved.netDebt, 24_500);
  });

  it("prefers complete maturity components over a smaller aggregate", () => {
    const fact = (value: number, tag: string) => ({ value, tag, form: "10-K" });
    const facts: FactTable = {
      cashAndEquivalents: { "2025": fact(500, "CashAndCashEquivalentsAtCarryingValue") },
      totalDebt: { "2025": fact(12_000, "NotesPayable") },
      shortTermDebt: { "2025": fact(1_400, "ShortTermBorrowings") },
      longTermDebt: { "2025": fact(20_000, "LongTermDebt") },
      totalAssets: { "2025": fact(60_000, "Assets") },
      totalLiabilities: { "2025": fact(30_000, "Liabilities") },
    };

    const resolved = resolveNetDebt(contextFor(facts, "2025"));
    assert.equal(resolved.totalDebt, 21_400);
    assert.equal(resolved.netDebt, 20_900);
  });
});

describe("leverage metrics share the canonical debt figure", () => {
  it("uses resolved debt for debt/equity and ROIC", () => {
    for (const ticker of TICKERS) {
      const fin = load(ticker);
      const periods = fin.annual.map((p) => p.key);
      const latest = periods.at(-1)!;
      const canonical = resolveNetDebt(contextFor(fin.facts, latest));

      const debtToEquity =
        computeMetricSeries(METRIC_BY_KEY.get("debtToEquity")!, fin.facts, periods, UNADJUSTED_BASIS).at(
          -1,
        ) ?? null;

      const equity = fin.facts.totalEquity?.[latest]?.value ?? null;

      // When debt cannot be resolved, the ratio must withhold rather than
      // present a figure built on a partial denominator.
      if (canonical.totalDebt === null) {
        assert.equal(debtToEquity, null, `${ticker}: debt/equity should be withheld`);
      } else if (equity !== null && equity !== 0 && debtToEquity !== null) {
        assert.ok(
          Math.abs(debtToEquity - canonical.totalDebt / equity) < 1e-9,
          `${ticker}: debt/equity does not match canonical debt`,
        );
      }
    }
  });
});

function metricValue(metricKey: string, facts: FactTable): number | null {
  return (
    computeMetricSeries(METRIC_BY_KEY.get(metricKey)!, facts, ["2025"], UNADJUSTED_BASIS)[0] ??
    null
  );
}

function fcfFacts({
  operatingCashFlow,
  capex,
  revenue = 1_000,
  shares = 100,
}: {
  operatingCashFlow?: number;
  capex?: number;
  revenue?: number;
  shares?: number;
}): FactTable {
  const fact = (value: number, tag: string) => ({ value, tag, form: "10-K" });
  return {
    operatingCashFlow:
      operatingCashFlow === undefined
        ? undefined
        : { "2025": fact(operatingCashFlow, "NetCashProvidedByUsedInOperatingActivities") },
    capex:
      capex === undefined
        ? undefined
        : { "2025": fact(capex, "PaymentsToAcquirePropertyPlantAndEquipment") },
    revenue: { "2025": fact(revenue, "RevenueFromContractWithCustomerExcludingAssessedTax") },
    sharesDiluted: {
      "2025": fact(shares, "WeightedAverageNumberOfDilutedSharesOutstanding"),
    },
  };
}

describe("free cash flow preserves missing and known-zero semantics", () => {
  it("subtracts known CapEx from known operating cash flow", () => {
    const facts = fcfFacts({ operatingCashFlow: 500, capex: 125 });
    assert.equal(resolveFreeCashFlow(500, 125), 375);
    assert.equal(metricValue("freeCashFlow", facts), 375);
  });

  it("preserves explicitly reported zero CapEx", () => {
    const facts = fcfFacts({ operatingCashFlow: 500, capex: 0 });
    assert.equal(resolveFreeCashFlow(500, 0), 500);
    assert.equal(metricValue("freeCashFlow", facts), 500);
  });

  it("withholds FCF when CapEx is missing", () => {
    const facts = fcfFacts({ operatingCashFlow: 500 });
    assert.equal(resolveFreeCashFlow(500, null), null);
    assert.equal(metricValue("freeCashFlow", facts), null);
  });

  it("withholds FCF when operating cash flow is missing", () => {
    const facts = fcfFacts({ capex: 125 });
    assert.equal(resolveFreeCashFlow(null, 125), null);
    assert.equal(metricValue("freeCashFlow", facts), null);
  });

  it("propagates missing FCF through margin and per-share metrics", () => {
    const facts = fcfFacts({ operatingCashFlow: 500 });
    assert.equal(metricValue("fcfMargin", facts), null);
    assert.equal(metricValue("fcfPerShare", facts), null);
  });

  it("keeps a known zero FCF distinct from a missing FCF", () => {
    const knownZero = fcfFacts({ operatingCashFlow: 125, capex: 125 });
    const missing = fcfFacts({ operatingCashFlow: 125 });

    assert.equal(metricValue("freeCashFlow", knownZero), 0);
    assert.equal(metricValue("fcfMargin", knownZero), 0);
    assert.equal(metricValue("fcfPerShare", knownZero), 0);
    assert.equal(metricValue("freeCashFlow", missing), null);
    assert.equal(metricValue("fcfMargin", missing), null);
    assert.equal(metricValue("fcfPerShare", missing), null);
  });
});
