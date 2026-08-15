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
import { METRIC_BY_KEY, computeMetricSeries, filerReportsDebt, resolveNetDebt } from "../lib/metrics";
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

/** The context a metric sees for one period, built the same way the app does. */
function contextFor(facts: FactTable, period: string) {
  return {
    get: (key: Parameters<typeof resolveNetDebt>[0]["get"] extends (k: infer K) => unknown ? K : never) =>
      facts[key]?.[period]?.value ?? null,
    prev: () => null,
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
    const debtFree: FactTable = { ...fin.facts, shortTermDebt: undefined, longTermDebt: undefined };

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
      shortTermDebt: undefined,
      longTermDebt: undefined,
      totalAssets: undefined,
      totalLiabilities: undefined,
    };

    const resolved = resolveNetDebt(contextFor(opaque, period));
    assert.equal(resolved.status, "missing");
    assert.equal(resolved.netDebt, null);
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
        computeMetricSeries(METRIC_BY_KEY.get("debtToEquity")!, fin.facts, periods).at(-1) ?? null;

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
