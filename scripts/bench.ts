/**
 * Server-side pipeline benchmark.
 *
 *   npx tsx scripts/bench.ts
 *
 * Times each phase of a company page independently so a slow route can be
 * attributed to fetching, normalization, or calculation rather than guessed at.
 * Run with a cleared .cache to measure cold, again to measure warm.
 */
import { loadCompany } from "../lib/company-data";
import { buildMetricLineage } from "../lib/lineage";
import { METRICS, computeMetricSeries, metricGroups, shareBasisOf } from "../lib/metrics";
import { secFetchJson } from "../lib/sec/client";
import { normalizeCompanyFacts, type CompanyFacts } from "../lib/sec/normalize";
import { lookupTicker } from "../lib/sec/tickers";
import { buildSeriesCatalog } from "../lib/studio-data";
import { buildAnchor, buildHistory, buildWaccInputs, deriveDefaults } from "../lib/valuation/inputs";
import { runDcf } from "../lib/valuation/dcf";
import { buildScenarios } from "../lib/valuation/scenarios";
import { buildSensitivityGrid } from "../lib/valuation/sensitivity";

const TICKERS = ["AAPL", "MSFT", "AMZN", "ANET", "AAOI", "ETS"];

async function time<T>(fn: () => Promise<T> | T): Promise<[T, number]> {
  const start = performance.now();
  const value = await fn();
  return [value, performance.now() - start];
}

const ms = (n: number) => n.toFixed(0).padStart(7);

async function main() {
  console.log(
    "\nticker  payloadMB  secFetch  normalize   loadCo   ratios   studio      dcf  sensitivity",
  );
  console.log("-".repeat(92));

  for (const ticker of TICKERS) {
    try {
      // Raw SEC fetch and normalization, measured apart from the cached path.
      const record = await lookupTicker(ticker);
      const [raw, fetchMs] = await time(() =>
        secFetchJson<CompanyFacts>(
          `https://data.sec.gov/api/xbrl/companyfacts/CIK${record!.cik}.json`,
        ),
      );
      const payloadMb = raw ? JSON.stringify(raw).length / 1e6 : 0;
      const [, normalizeMs] = await time(() => normalizeCompanyFacts(raw!));

      // The loader every page actually calls.
      const [data, loadMs] = await time(() => loadCompany(ticker));
      const fin = data.financials;
      const periods = fin.annual.slice(-10);
      const basis = shareBasisOf(fin, data.prices?.splits ?? null);

      // Ratios page: lineage for every metric in every period.
      const [, ratiosMs] = await time(() =>
        metricGroups().flatMap(({ metrics }) =>
          metrics.map((m) =>
            periods.map((p, i) =>
              buildMetricLineage(m, fin.facts, p, i > 0 ? periods[i - 1] : null, basis, {
                cik: fin.profile.cik,
              }),
            ),
          ),
        ),
      );

      // For comparison: the same metrics without lineage.
      const [, plainMs] = await time(() =>
        METRICS.map((m) =>
          computeMetricSeries(m, fin.facts, periods.map((p) => p.key), basis),
        ),
      );

      const [, studioMs] = await time(() => buildSeriesCatalog(fin, data.prices?.splits ?? null, data.marketCap));

      const [dcfBits, dcfMs] = await time(() => {
        const anchor = buildAnchor(data);
        const history = buildHistory(fin, 5);
        const { assumptions } = deriveDefaults(history);
        buildWaccInputs(data);
        const scenario = buildScenarios(assumptions).base;
        return { anchor, outcome: runDcf(anchor, scenario.assumptions), a: scenario.assumptions };
      });

      const [, sensMs] = await time(() =>
        dcfBits.outcome.ok ? buildSensitivityGrid(dcfBits.anchor, dcfBits.a) : null,
      );

      console.log(
        `${ticker.padEnd(7)}${payloadMb.toFixed(1).padStart(9)}${ms(fetchMs)}${ms(normalizeMs)}` +
          `${ms(loadMs)}${ms(ratiosMs)}${ms(studioMs)}${ms(dcfMs)}${ms(sensMs)}` +
          `   (ratios without lineage: ${plainMs.toFixed(0)}ms)`,
      );
    } catch (err) {
      console.log(`${ticker.padEnd(7)}  ERROR ${(err as Error).message}`);
    }
  }
  console.log("");
}

main();
