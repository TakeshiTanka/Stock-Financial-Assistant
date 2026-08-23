import { loadCompany } from "../lib/company-data";
import { buildAnchor, buildHistory, deriveDefaults } from "../lib/valuation/inputs";
import { buildScenarios } from "../lib/valuation/scenarios";
import { buildDcfSensitivityMatrix } from "../lib/valuation/sensitivity";

const TICKERS = ["AAPL", "MSFT", "AMZN", "ANET", "AAOI", "ETS", "JPM", "O"];

async function main() {
  console.log("\nDCF sensitivity cross-issuer audit");
  for (const ticker of TICKERS) {
    try {
      const data = await loadCompany(ticker);
      const anchor = buildAnchor(data);
      const { assumptions: drivers } = deriveDefaults(buildHistory(data.financials, 5));
      const scenarios = buildScenarios(drivers);
      const base = buildDcfSensitivityMatrix(anchor, scenarios.base.assumptions, { scenarioId: "base" });
      const exit = buildDcfSensitivityMatrix(
        anchor,
        { ...scenarios.base.assumptions, terminalMethod: "exitMultiple" },
        { scenarioId: "base" },
      );
      const serialization = JSON.stringify({ base, exit });
      const violations = /NaN|Infinity|undefined/.test(serialization)
        ? ["unsafe serialization"]
        : [];
      const summary = (matrix: typeof base) => matrix.available
        ? `${matrix.size}x${matrix.size}; center ${matrix.center.detail?.impliedSharePrice.toFixed(2) ?? matrix.center.state}; valid ${matrix.range?.validCells ?? 0}`
        : `${matrix.state}; ${matrix.reason}`;
      console.log(`\n${ticker} · ${anchor.classification.label}`);
      console.log(`  perpetuity: ${summary(base)}`);
      console.log(`  exit:       ${summary(exit)}`);
      console.log(`  integrity:  ${violations.length ? violations.join("; ") : "PASS"}`);
      if (violations.length) process.exitCode = 1;
    } catch (error) {
      console.log(`\n${ticker} · FAILED · ${error instanceof Error ? error.message : "Unknown error"}`);
      process.exitCode = 1;
    }
  }
  console.log("");
}

void main();
