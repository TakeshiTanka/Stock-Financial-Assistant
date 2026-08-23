import { loadCompany } from "../lib/company-data";
import {
  buildQuarterlyCompanyFinancials,
  quarterlyObservationCounts,
  type QuarterlySeriesId,
} from "../lib/quarterly";

const TICKERS = ["AAPL", "MSFT", "AMZN", "ANET", "AAOI", "ETS", "COST", "JPM", "O", "NVDA"];
const CORE: QuarterlySeriesId[] = [
  "revenue",
  "operatingIncome",
  "netIncome",
  "epsDiluted",
  "operatingCashFlow",
  "capex",
  "freeCashFlow",
  "cashAndInvestments",
  "totalDebt",
  "netDebt",
];

function compact(value: number | null): string {
  if (value === null) return "missing";
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  return value.toFixed(2);
}

async function checkTicker(ticker: string): Promise<string> {
  const data = await loadCompany(ticker);
  const model = buildQuarterlyCompanyFinancials(data.financials, data.prices?.splits ?? null, {
    limit: 12,
  });
  const index = model.quarters.length - 1;
  const latest = model.latestQuarter;
  if (!latest || index < 0) return `${ticker}: no quarterly observations`;

  for (const series of Object.values(model.series)) {
    for (const point of series.values) {
      if (point.value !== null && !Number.isFinite(point.value)) {
        throw new Error(`${ticker} ${series.id}: non-finite quarterly value`);
      }
    }
  }

  const values = CORE.map((key) => {
    const point = model.series[key].values[index];
    return `${key}=${compact(point.value)}[${point.status}]`;
  }).join(" ");
  const counts = quarterlyObservationCounts(model);
  return `${ticker} ${latest.key} ${latest.durationDays ?? "?"}d direct=${counts.direct} derived=${counts.derived} missing=${counts.missing}\n  ${values}`;
}

async function main() {
  // A small fixed worker pool avoids turning cross-issuer QA into an
  // uncontrolled burst when a local cache entry has expired.
  const pending = [...TICKERS];
  const results: string[] = [];
  const workers = Array.from({ length: 3 }, async () => {
    while (pending.length) {
      const ticker = pending.shift();
      if (!ticker) return;
      try {
        results.push(await checkTicker(ticker));
      } catch (error) {
        results.push(`${ticker}: ERROR ${(error as Error).message}`);
      }
    }
  });
  await Promise.all(workers);
  for (const ticker of TICKERS) {
    console.log(results.find((result) => result.startsWith(`${ticker} `) || result.startsWith(`${ticker}:`)));
  }
  if (results.some((result) => result.includes(": ERROR"))) process.exitCode = 1;
}

void main();
