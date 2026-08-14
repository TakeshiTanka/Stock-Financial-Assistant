/**
 * Data-accuracy harness. Pulls real SEC filings and compares the normalized
 * output against figures verified by hand from the filings themselves.
 *
 *   npx tsx scripts/check-data.ts [TICKER...]
 */
import { getFinancials } from "../lib/sec/company";
import type { LineItemKey } from "../lib/types";

const EXPECTED: Record<string, Partial<Record<LineItemKey, Record<string, number>>>> = {
  // Apple 10-K, fiscal years ending late September (values in USD).
  AAPL: {
    revenue: {
      "2024": 391_035_000_000,
      "2023": 383_285_000_000,
      "2022": 394_328_000_000,
      "2021": 365_817_000_000,
    },
    netIncome: {
      "2024": 93_736_000_000,
      "2023": 96_995_000_000,
      "2022": 99_803_000_000,
      "2021": 94_680_000_000,
    },
    totalAssets: { "2023": 352_583_000_000, "2022": 352_755_000_000 },
  },
  // Microsoft 10-K, fiscal years ending June 30.
  MSFT: {
    revenue: { "2024": 245_122_000_000, "2023": 211_915_000_000, "2022": 198_270_000_000 },
    netIncome: { "2024": 88_136_000_000, "2023": 72_361_000_000, "2022": 72_738_000_000 },
  },
  // NVIDIA 10-K, fiscal years ending late January. NVIDIA labels the year ending
  // 28 Jan 2024 "fiscal 2024", so these keys confirm we adopt the filer's own
  // designation rather than deriving one from the end date.
  NVDA: {
    revenue: { "2024": 60_922_000_000, "2023": 26_974_000_000 },
    netIncome: { "2024": 29_760_000_000, "2023": 4_368_000_000 },
  },
};

const fmt = (n: number) => (n / 1e9).toFixed(3) + "B";

async function check(ticker: string) {
  console.log(`\n${"=".repeat(64)}\n${ticker}\n${"=".repeat(64)}`);
  const started = Date.now();
  const fin = await getFinancials(ticker);
  const elapsed = Date.now() - started;

  console.log(`${fin.profile.name}  (CIK ${fin.profile.cik}, ${fin.profile.sicDescription ?? "?"})`);
  console.log(`fetched in ${elapsed}ms · ${fin.annual.length} annual · ${fin.quarterly.length} quarterly\n`);

  const years = fin.annual.map((p) => p.key);
  console.log("annual periods:", years.join(", "));
  console.log("period ends:   ", fin.annual.map((p) => p.end).join(", "));

  const rows: LineItemKey[] = ["revenue", "grossProfit", "operatingIncome", "netIncome", "totalAssets", "operatingCashFlow", "capex"];
  console.log("\n" + "line item".padEnd(22) + years.slice(-6).map((y) => y.padStart(12)).join(""));
  for (const key of rows) {
    const series = fin.facts[key];
    const cells = years.slice(-6).map((y) => {
      const v = series?.[y];
      return (v ? fmt(v.value) + (v.derived ? "*" : "") : "—").padStart(12);
    });
    console.log(key.padEnd(22) + cells.join(""));
  }

  let pass = 0;
  let fail = 0;

  // Internal consistency: the four quarters of a completed fiscal year must add
  // back up to the reported annual figure. This is what catches a bad Q4
  // derivation or a misaligned quarter, independent of any hardcoded values.
  console.log("\nquarterly reconciliation (sum of quarters vs. reported year):");
  let reconciled = 0;
  for (const year of fin.annual.slice(-6)) {
    const quarters = fin.quarterly.filter((p) => p.fiscalYear === year.fiscalYear);
    if (quarters.length !== 4) continue;
    const annualValue = fin.facts.revenue?.[year.key]?.value;
    const parts = quarters.map((p) => fin.facts.revenue?.[`Q:${p.key}`]?.value);
    if (annualValue === undefined || parts.some((v) => v === undefined)) continue;

    const sum = (parts as number[]).reduce((a, b) => a + b, 0);
    const drift = Math.abs(sum - annualValue) / annualValue;
    reconciled++;
    if (drift < 0.005) {
      pass++;
      console.log(`  PASS  FY${year.fiscalYear} revenue: quarters sum to ${fmt(sum)}`);
    } else {
      fail++;
      console.log(
        `  FAIL  FY${year.fiscalYear} revenue: quarters sum to ${fmt(sum)}, year reports ${fmt(annualValue)}`,
      );
    }
  }
  if (!reconciled) console.log("  (no fiscal year had all four quarters available)");

  const expected = EXPECTED[ticker];
  if (!expected) return { pass, fail };
  console.log("\nverification against filed figures:");
  for (const [key, periods] of Object.entries(expected)) {
    for (const [period, want] of Object.entries(periods!)) {
      const got = fin.facts[key as LineItemKey]?.[period]?.value;
      // Allow a hair of tolerance for rounding, not for genuine mismatches.
      const ok = got !== undefined && Math.abs(got - want) / want < 0.0001;
      if (ok) {
        pass++;
        console.log(`  PASS  ${key} ${period} = ${fmt(want)}`);
      } else {
        fail++;
        console.log(`  FAIL  ${key} ${period}: expected ${fmt(want)}, got ${got === undefined ? "nothing" : fmt(got)}`);
      }
    }
  }
  return { pass, fail };
}

async function main() {
  const tickers = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(EXPECTED);
  let pass = 0;
  let fail = 0;
  for (const t of tickers) {
    try {
      const r = await check(t);
      pass += r.pass;
      fail += r.fail;
    } catch (err) {
      fail++;
      console.error(`\n${t}: ERROR ${(err as Error).message}`);
    }
  }
  console.log(`\n${"=".repeat(64)}\n${pass} passed, ${fail} failed\n`);
  process.exit(fail ? 1 : 0);
}

main();
