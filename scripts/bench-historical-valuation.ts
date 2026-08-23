/**
 * Historical valuation loading and computation benchmark.
 *
 * Use RESEARCH_CACHE_DIR to isolate a cold disk cache. The second pass is warm
 * in the same process. Route payloads are measured by bench-payload.ts.
 */
import { performance } from "node:perf_hooks";
import { loadCompany } from "../lib/company-data";
import { computeHistoricalStatistics, observationsForPeriod } from "../lib/historical-valuation/engine";
import { buildHistoricalValuationFromData } from "../lib/historical-valuation/company";
import { HISTORICAL_VALUATION_METRIC_IDS, type HistoricalValuationPeriod } from "../lib/historical-valuation/types";

const TICKER = process.env.BENCH_TICKER ?? "AAPL";
const PERIODS: HistoricalValuationPeriod[] = ["1Y", "3Y", "5Y", "max"];
const nativeFetch = globalThis.fetch;
let externalRequests = 0;

globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (/^https?:\/\//.test(url) && !/^https?:\/\/(?:localhost|127\.0\.0\.1)/.test(url)) {
    externalRequests += 1;
  }
  return nativeFetch(input, init);
};

async function measure(pass: "first" | "warm") {
  externalRequests = 0;
  const loadStarted = performance.now();
  const company = await loadCompany(TICKER);
  const loadedAt = performance.now();
  const data = buildHistoricalValuationFromData(company);
  const builtAt = performance.now();
  const rows = PERIODS.map((period) => {
    const started = performance.now();
    const selected = observationsForPeriod(data.observations, period);
    const stats = HISTORICAL_VALUATION_METRIC_IDS.map((metricId) =>
      computeHistoricalStatistics(data.observations, metricId, period),
    );
    return {
      period,
      observations: selected.length,
      valid: stats.reduce((sum, statistic) => sum + statistic.observationCount, 0),
      computationMs: performance.now() - started,
    };
  });
  return {
    pass,
    externalRequests,
    loadMs: loadedAt - loadStarted,
    buildMs: builtAt - loadedAt,
    totalObservations: data.observations.length,
    rows,
  };
}

async function main() {
  const measurements = [await measure("first"), await measure("warm")];
  console.log(`\nHistorical valuation benchmark (${TICKER}; caller-controlled disk cache)`);
  console.log("pass   period  obs  valid  statistics  load  build  external");
  console.log("-".repeat(69));
  for (const measurement of measurements) {
    for (const row of measurement.rows) {
      console.log(
        `${measurement.pass.padEnd(7)}${row.period.padEnd(8)}` +
        `${String(row.observations).padStart(4)}${String(row.valid).padStart(7)}` +
        `${`${row.computationMs.toFixed(2)}ms`.padStart(12)}` +
        `${`${measurement.loadMs.toFixed(0)}ms`.padStart(7)}` +
        `${`${measurement.buildMs.toFixed(1)}ms`.padStart(8)}` +
        `${String(measurement.externalRequests).padStart(10)}`,
      );
    }
  }
  console.log(`\nMaximum generated observations: ${measurements[0].totalObservations}\n`);
}

void main();
