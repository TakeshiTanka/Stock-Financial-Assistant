/**
 * Data-accuracy harness.
 *
 * Runs three kinds of check against live SEC filings:
 *
 *  1. Spot values   — figures verified by hand from the filings themselves.
 *  2. Invariants    — properties that must hold for *any* filer, so they catch
 *                     normalization bugs on companies nobody has checked by hand.
 *  3. Coverage      — which line items resolved, so sector taxonomy gaps are
 *                     visible rather than silently rendering as "—".
 *
 *   npx tsx scripts/check-data.ts              # full sector sweep
 *   npx tsx scripts/check-data.ts AAPL JPM     # specific tickers
 *   npx tsx scripts/check-data.ts --quick      # spot-value tickers only
 */
import { getFinancials } from "../lib/sec/company";
import type { Financials, LineItemKey } from "../lib/types";

/**
 * Deliberately spans sectors whose XBRL taxonomies differ. Banks, insurers and
 * REITs are the ones that break assumptions built on tech and retail filers:
 * they report no gross profit, no operating income, and often no current/
 * noncurrent balance sheet split at all.
 */
const UNIVERSE: Record<string, string[]> = {
  "Tech / Software": ["AAPL", "MSFT", "NVDA", "GOOGL", "CRM"],
  "Retail / Consumer": ["COST", "TGT", "WMT", "NKE"],
  Banks: ["JPM", "BAC", "WFC"],
  Insurance: ["BRK.B", "PGR", "ALL"],
  REITs: ["O", "SPG", "PLD"],
  Energy: ["XOM", "CVX"],
  Healthcare: ["JNJ", "UNH", "PFE"],
  Industrials: ["CAT", "BA"],
  "Loss-making / Growth": ["RIVN", "SNOW"],
  Utilities: ["NEE", "DUK"],
};

/** Figures read by hand from the filings. */
const EXPECTED: Record<string, Partial<Record<LineItemKey, Record<string, number>>>> = {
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
  MSFT: {
    revenue: { "2024": 245_122_000_000, "2023": 211_915_000_000, "2022": 198_270_000_000 },
    netIncome: { "2024": 88_136_000_000, "2023": 72_361_000_000, "2022": 72_738_000_000 },
  },
  // NVIDIA labels the year ending 28 Jan 2024 "fiscal 2024", confirming we adopt
  // the filer's own designation rather than deriving one from the end date.
  NVDA: {
    revenue: { "2024": 60_922_000_000, "2023": 26_974_000_000 },
    netIncome: { "2024": 29_760_000_000, "2023": 4_368_000_000 },
  },
  // Target calls the year ending 3 Feb 2024 "fiscal 2023" — the opposite
  // convention to NVIDIA for a nearly identical year-end.
  TGT: {
    revenue: { "2023": 107_412_000_000, "2022": 109_120_000_000 },
  },
  JPM: {
    totalAssets: { "2023": 3_875_393_000_000 },
    netIncome: { "2023": 49_552_000_000 },
  },
};

/** Line items expected on essentially every filer, used for the coverage score. */
const CORE_ITEMS: LineItemKey[] = [
  "revenue",
  "netIncome",
  "totalAssets",
  "totalEquity",
  "operatingCashFlow",
];

const EXTENDED_ITEMS: LineItemKey[] = [
  "grossProfit",
  "operatingIncome",
  "capex",
  "totalLiabilities",
  "cashAndEquivalents",
  "sharesDiluted",
  "epsDiluted",
];

interface Failure {
  ticker: string;
  check: string;
  detail: string;
}

const fmt = (n: number) => {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1e12) return `${sign}${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(1)}M`;
  return `${sign}${abs.toFixed(0)}`;
};

const value = (fin: Financials, key: LineItemKey, period: string) =>
  fin.facts[key]?.[period]?.value ?? null;

const isDerived = (fin: Financials, key: LineItemKey, period: string) =>
  fin.facts[key]?.[period]?.derived === true;

/* ------------------------------------------------------------------ checks */

/**
 * Properties that must hold regardless of who filed.
 *
 * Returns genuine failures separately from restatements — real-world accounting
 * events that legitimately break reconciliation and should be surfaced to the
 * analyst rather than treated as defects.
 */
function checkInvariants(
  ticker: string,
  fin: Financials,
): { failures: Failure[]; restatements: Failure[] } {
  const failures: Failure[] = [];
  const restatements: Failure[] = [];
  const years = fin.annual;

  // Period labels must be unique — a collision means two fiscal years collapsed
  // into one column and one of them is silently unreachable.
  const keys = years.map((p) => p.key);
  const duplicates = keys.filter((k, i) => keys.indexOf(k) !== i);
  if (duplicates.length) {
    failures.push({
      ticker,
      check: "unique-periods",
      detail: `duplicate fiscal year labels: ${[...new Set(duplicates)].join(", ")}`,
    });
  }

  // Period ends must strictly increase; out-of-order periods mean the clustering
  // step merged or mis-sorted filings.
  for (let i = 1; i < years.length; i++) {
    if (years[i].end <= years[i - 1].end) {
      failures.push({
        ticker,
        check: "ordered-periods",
        detail: `period ends not increasing: ${years[i - 1].end} then ${years[i].end}`,
      });
      break;
    }
  }

  for (const year of years) {
    // Balance sheet identity:
    //   assets = liabilities + temporary equity + parent equity + NCI
    // Noncontrolling interests and redeemable preferred both sit outside
    // StockholdersEquity, so omitting them makes filers with joint ventures or
    // pre-IPO preferred look badly unbalanced when they are not.
    // Skipped when totalLiabilities was computed as assets minus equity, which
    // would make the check circular.
    const assets = value(fin, "totalAssets", year.key);
    const liabilities = value(fin, "totalLiabilities", year.key);
    const equity = value(fin, "totalEquity", year.key);
    if (
      assets !== null &&
      liabilities !== null &&
      equity !== null &&
      assets !== 0 &&
      !isDerived(fin, "totalLiabilities", year.key)
    ) {
      const nci = value(fin, "minorityInterest", year.key) ?? 0;
      const temp = value(fin, "temporaryEquity", year.key) ?? 0;
      const right = liabilities + equity + nci + temp;
      const gap = Math.abs(assets - right) / Math.abs(assets);
      if (gap > 0.02) {
        failures.push({
          ticker,
          check: "balance-sheet-identity",
          detail:
            `FY${year.fiscalYear}: assets ${fmt(assets)} vs L+E ${fmt(right)} ` +
            `(${(gap * 100).toFixed(1)}% gap; nci ${fmt(nci)}, temp equity ${fmt(temp)})`,
        });
      }
    }

    // Gross profit cannot exceed revenue.
    const revenue = value(fin, "revenue", year.key);
    const gross = value(fin, "grossProfit", year.key);
    if (revenue !== null && gross !== null && revenue > 0 && gross > revenue * 1.001) {
      failures.push({
        ticker,
        check: "gross-profit-bound",
        detail: `FY${year.fiscalYear}: gross profit ${fmt(gross)} exceeds revenue ${fmt(revenue)}`,
      });
    }
  }

  // Quarters must reconcile to the reported year.
  for (const year of years.slice(-6)) {
    const quarters = fin.quarterly.filter((p) => p.fiscalYear === year.fiscalYear);
    if (quarters.length !== 4) continue;
    const annual = value(fin, "revenue", year.key);
    const parts = quarters.map((p) => value(fin, "revenue", `Q:${p.key}`));
    if (annual === null || annual === 0 || parts.some((v) => v === null)) continue;

    const sum = (parts as number[]).reduce((a, b) => a + b, 0);
    const drift = Math.abs(sum - annual) / Math.abs(annual);
    if (drift <= 0.005) continue;

    // A mismatch is only a bug if the figures came from the same filing. When
    // the quarters were sourced from different accessions than the annual
    // figure, the gap is a restatement — a spin-off or discontinued operation
    // reported one way in the original 10-Qs and another way afterwards.
    // Johnson & Johnson's 2023 Kenvue separation does exactly this. As-reported
    // data genuinely cannot reconcile across that boundary, and forcing it to
    // would mean silently restating the quarters.
    const annualAccession = fin.facts.revenue?.[year.key]?.accession;
    const quarterAccessions = quarters.map((p) => fin.facts.revenue?.[`Q:${p.key}`]?.accession);
    const sameFiling = quarterAccessions.every((a) => a === annualAccession);

    const detail = `FY${year.fiscalYear}: quarters sum to ${fmt(sum)}, year reports ${fmt(annual)}`;
    if (sameFiling) {
      failures.push({ ticker, check: "quarterly-reconciliation", detail });
    } else {
      restatements.push({ ticker, check: "restatement", detail });
    }
  }

  return { failures, restatements };
}

function checkSpotValues(ticker: string, fin: Financials): { failures: Failure[]; passed: number } {
  const expected = EXPECTED[ticker];
  const failures: Failure[] = [];
  let passed = 0;
  if (!expected) return { failures, passed };

  for (const [key, periods] of Object.entries(expected)) {
    for (const [period, want] of Object.entries(periods!)) {
      const got = value(fin, key as LineItemKey, period);
      if (got !== null && Math.abs(got - want) / want < 0.0001) {
        passed++;
      } else {
        failures.push({
          ticker,
          check: "spot-value",
          detail: `${key} ${period}: expected ${fmt(want)}, got ${got === null ? "nothing" : fmt(got)}`,
        });
      }
    }
  }
  return { failures, passed };
}

/** Fraction of line items that resolved over the most recent five years. */
function coverage(fin: Financials, items: LineItemKey[]): number {
  const years = fin.annual.slice(-5);
  if (!years.length) return 0;
  let present = 0;
  for (const item of items) {
    if (years.some((y) => value(fin, item, y.key) !== null)) present++;
  }
  return present / items.length;
}

function missingItems(fin: Financials, items: LineItemKey[]): LineItemKey[] {
  const years = fin.annual.slice(-5);
  return items.filter((item) => !years.some((y) => value(fin, item, y.key) !== null));
}

/* -------------------------------------------------------------------- main */

async function main() {
  const args = process.argv.slice(2);
  const quick = args.includes("--quick");
  const explicit = args.filter((a) => !a.startsWith("--"));

  const sectors: Array<[string, string[]]> = explicit.length
    ? [["Requested", explicit]]
    : quick
      ? [["Spot-checked", Object.keys(EXPECTED)]]
      : Object.entries(UNIVERSE);

  const failures: Failure[] = [];
  const restatements: Failure[] = [];
  let spotPassed = 0;
  const rows: Array<{
    sector: string;
    ticker: string;
    name: string;
    years: number;
    core: number;
    extended: number;
    missing: LineItemKey[];
    ms: number;
  }> = [];

  for (const [sector, tickers] of sectors) {
    for (const ticker of tickers) {
      const started = Date.now();
      try {
        const fin = await getFinancials(ticker);
        const ms = Date.now() - started;

        const invariants = checkInvariants(ticker, fin);
        failures.push(...invariants.failures);
        restatements.push(...invariants.restatements);
        const spot = checkSpotValues(ticker, fin);
        failures.push(...spot.failures);
        spotPassed += spot.passed;

        rows.push({
          sector,
          ticker,
          name: fin.profile.name.slice(0, 26),
          years: fin.annual.length,
          core: coverage(fin, CORE_ITEMS),
          extended: coverage(fin, EXTENDED_ITEMS),
          missing: missingItems(fin, [...CORE_ITEMS, ...EXTENDED_ITEMS]),
          ms,
        });
        process.stdout.write(".");
      } catch (err) {
        failures.push({ ticker, check: "load", detail: (err as Error).message });
        process.stdout.write("x");
      }
    }
  }
  process.stdout.write("\n");

  // ---------------------------------------------------------- coverage table
  console.log(
    `\n${"ticker".padEnd(8)}${"company".padEnd(28)}${"yrs".padStart(4)}${"core".padStart(7)}${"ext".padStart(6)}${"ms".padStart(7)}  missing`,
  );
  console.log("-".repeat(110));

  let currentSector = "";
  for (const row of rows) {
    if (row.sector !== currentSector) {
      currentSector = row.sector;
      console.log(`\n${currentSector}`);
    }
    const core = `${(row.core * 100).toFixed(0)}%`;
    const ext = `${(row.extended * 100).toFixed(0)}%`;
    console.log(
      row.ticker.padEnd(8) +
        row.name.padEnd(28) +
        String(row.years).padStart(4) +
        core.padStart(7) +
        ext.padStart(6) +
        String(row.ms).padStart(7) +
        "  " +
        (row.missing.length ? row.missing.join(", ") : "—"),
    );
  }

  // ------------------------------------------------------------- conclusions
  const incompleteCore = rows.filter((r) => r.core < 1);
  console.log(`\n${"=".repeat(110)}`);
  console.log(`${rows.length} companies · ${spotPassed} spot values verified`);

  if (incompleteCore.length) {
    console.log(
      `\nIncomplete core coverage (${incompleteCore.length}): ` +
        incompleteCore.map((r) => `${r.ticker} ${(r.core * 100).toFixed(0)}%`).join(", "),
    );
  } else {
    console.log("\nCore coverage complete on every company.");
  }

  if (restatements.length) {
    console.log(
      `\n${restatements.length} restatement(s) detected — quarters and the annual figure come ` +
        `from different filings, so they reflect different accounting bases:`,
    );
    for (const r of restatements) console.log(`  ${r.ticker}: ${r.detail}`);
  }

  if (failures.length) {
    console.log(`\n${failures.length} FAILURES:`);
    for (const f of failures) console.log(`  [${f.check}] ${f.ticker}: ${f.detail}`);
  } else {
    console.log("\nAll invariants and spot values passed.");
  }

  process.exit(failures.length ? 1 : 0);
}

main();
