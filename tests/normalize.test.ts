/**
 * Offline normalizer tests.
 *
 *   npm test
 *
 * Every case here pins a bug that a real filer actually caused. They run against
 * committed fixtures rather than the network, so they are deterministic and can
 * gate a commit — unlike scripts/check-data.ts, which needs SEC to be reachable.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { normalizeCompanyFacts, type CompanyFacts } from "../lib/sec/normalize";
import type { Financials, LineItemKey } from "../lib/types";

const FIXTURE_DIR = path.join(process.cwd(), "tests", "fixtures");

function load(ticker: string): Pick<Financials, "annual" | "quarterly" | "facts"> {
  const raw = JSON.parse(
    fs.readFileSync(path.join(FIXTURE_DIR, `${ticker}.json`), "utf-8"),
  ) as CompanyFacts;
  return normalizeCompanyFacts(raw);
}

const val = (
  fin: Pick<Financials, "facts">,
  key: LineItemKey,
  period: string,
): number | null => fin.facts[key]?.[period]?.value ?? null;

/** Relative comparison — filings are exact, so the tolerance is only for float noise. */
function closeTo(actual: number | null, expected: number, tolerance = 1e-6) {
  assert.notEqual(actual, null, `expected ${expected}, got nothing`);
  const drift = Math.abs(actual! - expected) / Math.abs(expected);
  assert.ok(
    drift < tolerance,
    `expected ${expected.toLocaleString()}, got ${actual!.toLocaleString()} (${(drift * 100).toFixed(3)}% off)`,
  );
}

describe("as-reported values", () => {
  it("matches Apple's filed figures", () => {
    const fin = load("AAPL");
    closeTo(val(fin, "revenue", "2023"), 383_285_000_000);
    closeTo(val(fin, "revenue", "2022"), 394_328_000_000);
    closeTo(val(fin, "netIncome", "2023"), 96_995_000_000);
    closeTo(val(fin, "totalAssets", "2023"), 352_583_000_000);
  });

  it("reads a decade of history from a handful of filings", () => {
    // Each 10-K carries two or three comparative years, so ten years of history
    // does not require ten filings. Keying on the filing's own fiscal year
    // instead of the period dates would discard the comparatives.
    const fin = load("AAPL");
    assert.ok(fin.annual.length >= 10, `expected >= 10 annual periods, got ${fin.annual.length}`);
  });
});

describe("fiscal year labeling", () => {
  it("adopts NVIDIA's own designation for a January year-end", () => {
    // NVIDIA calls the year ending 28 Jan 2024 "fiscal 2024".
    const fin = load("NVDA");
    const period = fin.annual.find((p) => p.end.startsWith("2024-01"));
    assert.ok(period, "no period ending January 2024");
    assert.equal(period!.fiscalYear, 2024);
    closeTo(val(fin, "revenue", "2024"), 60_922_000_000);
  });

  it("adopts Target's opposite convention for a February year-end", () => {
    // Target calls the year ending 3 Feb 2024 "fiscal 2023" — the reverse of
    // NVIDIA's naming for a nearly identical year-end. No date-based rule gets
    // both right, which is why the filer's own label is used.
    const fin = load("TGT");
    const period = fin.annual.find((p) => p.end.startsWith("2024-02"));
    assert.ok(period, "no period ending February 2024");
    assert.equal(period!.fiscalYear, 2023);
  });

  it("never assigns the same label to two periods", () => {
    // Rivian's first 10-K stamps fy=2021 on its 2019 and 2020 comparatives; a
    // naive reading collapsed three fiscal years onto one label.
    for (const ticker of ["AAPL", "NVDA", "TGT", "PLD", "JNJ", "WFC", "COST"]) {
      const fin = load(ticker);
      const keys = fin.annual.map((p) => p.key);
      assert.equal(new Set(keys).size, keys.length, `${ticker} has duplicate period labels: ${keys}`);
    }
  });

  it("orders periods by increasing end date", () => {
    for (const ticker of ["AAPL", "NVDA", "TGT", "PLD", "JNJ", "WFC", "COST"]) {
      const fin = load(ticker);
      for (let i = 1; i < fin.annual.length; i++) {
        assert.ok(
          fin.annual[i].end > fin.annual[i - 1].end,
          `${ticker}: ${fin.annual[i - 1].end} then ${fin.annual[i].end}`,
        );
      }
    }
  });
});

describe("balance sheet completeness", () => {
  it("captures noncontrolling interests so Prologis balances", () => {
    // Prologis carries billions in NCI outside StockholdersEquity. Without that
    // line item the balance sheet appears ~10% short.
    const fin = load("PLD");
    const year = fin.annual.at(-2)!;
    const assets = val(fin, "totalAssets", year.key);
    const liabilities = val(fin, "totalLiabilities", year.key);
    const equity = val(fin, "totalEquity", year.key);
    const nci = val(fin, "minorityInterest", year.key);

    assert.ok(nci !== null && nci > 0, "expected a noncontrolling interest balance");
    assert.ok(assets && liabilities !== null && equity !== null);

    const gap = Math.abs(assets! - (liabilities! + equity! + nci!)) / assets!;
    assert.ok(gap < 0.02, `balance sheet off by ${(gap * 100).toFixed(1)}%`);
  });
});

describe("tag priority", () => {
  it("resolves bank revenue via the net-of-interest tag", () => {
    // Wells Fargo files both RevenuesNetOfInterestExpense (the bank analogue of
    // revenue) and InterestAndDividendIncomeOperating (gross interest income,
    // roughly double). Merging the tags and choosing by filing date would pick
    // between them arbitrarily, so order has to win.
    const fin = load("WFC");
    const year = fin.annual.at(-2)!;
    const revenue = fin.facts.revenue?.[year.key];
    assert.ok(revenue, "bank revenue did not resolve");
    assert.equal(revenue!.tag, "RevenuesNetOfInterestExpense");
  });
});

describe("definitional consistency", () => {
  it("does not back-fill Costco's gross profit on a different basis", () => {
    // Costco tags gross profit as net sales minus merchandise costs, excluding
    // membership fees. Deriving the untagged years from total revenue would put
    // a multi-billion step in the middle of the series.
    const fin = load("COST");
    const series = fin.facts.grossProfit ?? {};
    const derived = Object.entries(series).filter(([, v]) => v.derived);
    const reported = Object.entries(series).filter(([, v]) => !v.derived);

    if (reported.length > 0) {
      assert.equal(
        derived.length,
        0,
        `gross profit mixes ${reported.length} reported and ${derived.length} computed values`,
      );
    }
  });
});

describe("quarterly reconciliation", () => {
  it("makes Apple's four quarters sum to the reported year", () => {
    const fin = load("AAPL");
    let checked = 0;
    for (const year of fin.annual.slice(-5)) {
      const quarters = fin.quarterly.filter((p) => p.fiscalYear === year.fiscalYear);
      if (quarters.length !== 4) continue;
      const annual = val(fin, "revenue", year.key);
      const parts = quarters.map((p) => val(fin, "revenue", `Q:${p.key}`));
      if (annual === null || parts.some((v) => v === null)) continue;

      const sum = (parts as number[]).reduce((a, b) => a + b, 0);
      closeTo(sum, annual, 0.005);
      checked++;
    }
    assert.ok(checked >= 2, `expected to reconcile at least 2 years, checked ${checked}`);
  });

  it("leaves J&J's spin-off year unreconciled rather than silently restating", () => {
    // The Kenvue separation means 2023's original 10-Qs and its 10-K are on
    // different bases. As-reported data cannot reconcile across that boundary,
    // and forcing it to would mean restating the quarters without saying so.
    // The mismatch must therefore survive, and be attributable to different
    // filings rather than to a normalization bug.
    const fin = load("JNJ");
    const year = fin.annual.find((p) => p.fiscalYear === 2023);
    assert.ok(year, "no fiscal 2023 for JNJ");

    const quarters = fin.quarterly.filter((p) => p.fiscalYear === 2023);
    if (quarters.length !== 4) return;

    const annual = fin.facts.revenue?.[year!.key];
    const parts = quarters.map((p) => fin.facts.revenue?.[`Q:${p.key}`]);
    if (!annual || parts.some((p) => !p)) return;

    const sum = parts.reduce((a, p) => a + p!.value, 0);
    const drift = Math.abs(sum - annual.value) / annual.value;

    assert.ok(drift > 0.005, "expected the spin-off year not to reconcile");
    const sameFiling = parts.every((p) => p!.accession === annual.accession);
    assert.equal(sameFiling, false, "mismatch should trace to different filings, not a bug");
  });
});
