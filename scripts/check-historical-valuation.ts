import { loadCompany } from "../lib/company-data";
import { computeHistoricalStatistics } from "../lib/historical-valuation/engine";
import { buildHistoricalValuationFromData } from "../lib/historical-valuation/company";
import { HISTORICAL_VALUATION_METRIC_IDS } from "../lib/historical-valuation/types";

const TICKERS = ["AAPL", "MSFT", "AMZN", "ANET", "AAOI", "ETS", "JPM", "O", "NVDA"];

function shortStatus(value: ReturnType<typeof computeHistoricalStatistics>["current"]): string {
  return value.status === "valid" ? value.value.toFixed(2) : value.status;
}

async function main() {
  console.log("\nHistorical valuation cross-issuer audit");
  for (const ticker of TICKERS) {
    try {
      const data = buildHistoricalValuationFromData(await loadCompany(ticker));
      const violations: string[] = [];
      for (const observation of data.observations) {
        if (observation.financialPeriod?.filingDate && observation.financialPeriod.filingDate > observation.marketDate) {
          violations.push(`${observation.marketDate}: future financial filing`);
        }
        if (observation.balanceSheet?.filingDate && observation.balanceSheet.filingDate > observation.marketDate) {
          violations.push(`${observation.marketDate}: future balance filing`);
        }
        if (observation.balanceSheet?.debtFilingDate && observation.balanceSheet.debtFilingDate > observation.marketDate) {
          violations.push(`${observation.marketDate}: future debt filing`);
        }
        for (const availableOn of Object.values(observation.components.denominatorAvailableOn)) {
          if (availableOn && availableOn > observation.marketDate) {
            const hasValue = Object.entries(observation.components.denominatorAvailableOn)
              .some(([key, date]) => date === availableOn && observation.components.denominators[key as keyof typeof observation.components.denominators] !== null);
            if (hasValue) violations.push(`${observation.marketDate}: future denominator`);
          }
        }
      }
      if (/NaN|Infinity|undefined/.test(JSON.stringify(data))) violations.push("non-finite or undefined serialization");
      const first = data.observations[0]?.marketDate ?? "—";
      const last = data.observations.at(-1)?.marketDate ?? "—";
      console.log(`\n${ticker} · ${data.classificationLabel} · ${data.observations.length} obs · ${first} to ${last}`);
      console.log(`metrics: ${data.availableMetrics.join(", ") || "none"}`);
      for (const metricId of HISTORICAL_VALUATION_METRIC_IDS) {
        if (!data.availableMetrics.includes(metricId)) continue;
        const stats = computeHistoricalStatistics(data.observations, metricId, "5Y");
        console.log(
          `  ${metricId.padEnd(28)} current ${shortStatus(stats.current).padStart(13)}` +
          `  median ${stats.median?.toFixed(2).padStart(8) ?? "       —"}` +
          `  pct ${stats.currentPercentile?.toFixed(0).padStart(3) ?? "  —"}` +
          `  valid ${String(stats.observationCount).padStart(3)}`,
        );
      }
      console.log(`integrity: ${violations.length ? violations.join("; ") : "PASS"}`);
    } catch (error) {
      console.log(`\n${ticker} · FAILED · ${error instanceof Error ? error.message : "Unknown error"}`);
      process.exitCode = 1;
    }
  }
  console.log("");
}

void main();
