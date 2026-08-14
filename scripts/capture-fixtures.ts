/**
 * Capture trimmed `companyfacts` payloads for offline tests.
 *
 *   npx tsx scripts/capture-fixtures.ts
 *
 * Full payloads run to tens of megabytes, so each is reduced to the tags the
 * normalizer actually reads and the forms it accepts. Re-run this when adding a
 * concept; the committed fixtures are what let the test suite run without a
 * network and without hitting SEC on every change.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { secFetchJson } from "../lib/sec/client";
import { CONCEPTS } from "../lib/sec/concepts";
import { lookupTicker } from "../lib/sec/tickers";
import type { CompanyFacts } from "../lib/sec/normalize";

/** Each fixture pins a distinct failure mode found during the sector sweep. */
const FIXTURES: Array<{ ticker: string; why: string }> = [
  { ticker: "AAPL", why: "September year-end, complete tagging — the baseline case" },
  { ticker: "NVDA", why: "January year-end; filer labels it fiscal 2024, we must agree" },
  { ticker: "TGT", why: "February year-end labeled fiscal 2023 — opposite convention to NVDA" },
  { ticker: "PLD", why: "large noncontrolling interests; balance sheet only closes when NCI is included" },
  { ticker: "JNJ", why: "Kenvue separation; quarters legitimately do not reconcile to the year" },
  { ticker: "WFC", why: "bank taxonomy; revenue only resolves via RevenuesNetOfInterestExpense" },
  { ticker: "COST", why: "tags gross profit in one year only — must not be back-filled on a different basis" },
];

const WANTED_TAGS = new Set(CONCEPTS.flatMap((c) => c.tags));
const OUT_DIR = path.join(process.cwd(), "tests", "fixtures");

function trim(payload: CompanyFacts): CompanyFacts {
  const facts: CompanyFacts["facts"] = {};

  for (const [taxonomy, tags] of Object.entries(payload.facts ?? {})) {
    for (const [tag, entry] of Object.entries(tags)) {
      if (!WANTED_TAGS.has(tag)) continue;
      const units: Record<string, unknown[]> = {};
      for (const [unit, values] of Object.entries(entry.units ?? {})) {
        const kept = (values as Array<{ form?: string }>).filter((f) =>
          f.form?.startsWith("10-K") || f.form?.startsWith("10-Q"),
        );
        if (kept.length) units[unit] = kept;
      }
      if (!Object.keys(units).length) continue;
      facts[taxonomy] ??= {};
      facts[taxonomy][tag] = { label: entry.label, units: units as never };
    }
  }

  return { cik: payload.cik, entityName: payload.entityName, facts };
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const manifest: Array<{ ticker: string; cik: string; entityName: string; why: string; kb: number }> = [];

  for (const { ticker, why } of FIXTURES) {
    const record = await lookupTicker(ticker);
    if (!record) throw new Error(`No CIK for ${ticker}`);

    const payload = await secFetchJson<CompanyFacts>(
      `https://data.sec.gov/api/xbrl/companyfacts/CIK${record.cik}.json`,
    );
    if (!payload) throw new Error(`No companyfacts for ${ticker}`);

    const trimmed = trim(payload);
    const json = JSON.stringify(trimmed);
    await fs.writeFile(path.join(OUT_DIR, `${ticker}.json`), json, "utf-8");

    manifest.push({
      ticker,
      cik: record.cik,
      entityName: payload.entityName,
      why,
      kb: Math.round(json.length / 1024),
    });
    console.log(`${ticker.padEnd(6)} ${String(Math.round(json.length / 1024)).padStart(5)} KB  ${why}`);
  }

  await fs.writeFile(
    path.join(OUT_DIR, "manifest.json"),
    JSON.stringify({ capturedAt: new Date().toISOString(), fixtures: manifest }, null, 2),
    "utf-8",
  );
  console.log(`\n${manifest.length} fixtures written to tests/fixtures/`);
}

main();
