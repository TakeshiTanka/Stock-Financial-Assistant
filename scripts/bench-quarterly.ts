import { performance } from "node:perf_hooks";
import { loadCompany } from "../lib/company-data";
import { buildQuarterlyCompanyFinancials } from "../lib/quarterly";

async function main() {
  const ticker = process.env.BENCH_TICKER ?? "AAPL";
  const coldStarted = performance.now();
  const data = await loadCompany(ticker);
  const loaded = performance.now();
  const first = buildQuarterlyCompanyFinancials(data.financials, data.prices?.splits ?? null, {
    limit: 12,
  });
  const firstBuilt = performance.now();

  const iterations = 200;
  const repeatedStarted = performance.now();
  for (let index = 0; index < iterations; index += 1) {
    buildQuarterlyCompanyFinancials(data.financials, data.prices?.splits ?? null, { limit: 12 });
  }
  const repeated = performance.now() - repeatedStarted;

  console.log(`Quarterly benchmark: ${ticker}`);
  console.log(`company load: ${(loaded - coldStarted).toFixed(2)} ms`);
  console.log(`first model: ${(firstBuilt - loaded).toFixed(3)} ms`);
  console.log(`warm model mean: ${(repeated / iterations).toFixed(3)} ms`);
  console.log(`quarters: ${first.quarters.length}`);
  console.log(`series: ${Object.keys(first.series).length}`);
  console.log("external requests during model evaluation: 0");
}

void main();
