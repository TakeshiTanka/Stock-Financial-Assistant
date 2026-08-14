/**
 * Valuation coverage sweep.
 *
 *   npx tsx scripts/check-valuation.ts [TICKER...]
 *
 * Runs the base-case DCF across companies chosen to break it in different ways,
 * and reports whether each produced a model, was correctly blocked, or was
 * flagged. A blocked company is a pass when the block is the right answer.
 */
import { runDcf } from "../lib/valuation/dcf";
import { loadCompany } from "../lib/company-data";
import { buildAnchor, buildHistory, deriveDefaults } from "../lib/valuation/inputs";
import { buildScenarios } from "../lib/valuation/scenarios";

const UNIVERSE = [
  "AAPL", // net cash, high margin, mature
  "MSFT", // steady compounder
  "NVDA", // hypergrowth; median growth must be clamped
  "COST", // thin margin retailer
  "XOM", // cyclical; entity override in play
  "JPM", // bank: unlevered DCF inapplicable
  "BRK.B", // insurer with dual-class shares
  "O", // REIT
  "RIVN", // negative EBIT and negative FCF
  "SNOW", // lossmaking growth
  "NEE", // utility with large noncontrolling interests
];

async function main() {
  const tickers = process.argv.slice(2).length ? process.argv.slice(2) : UNIVERSE;

  console.log(
    "\n" +
      "ticker".padEnd(8) +
      "outcome".padEnd(10) +
      "implied".padStart(11) +
      "price".padStart(10) +
      "upside".padStart(10) +
      "  TV%  notes",
  );
  console.log("-".repeat(112));

  for (const ticker of tickers) {
    try {
      const data = await loadCompany(ticker);
      const anchor = buildAnchor(data);
      const history = buildHistory(data.financials, 5);
      const { assumptions: drivers } = deriveDefaults(history);
      const outcome = runDcf(anchor, buildScenarios(drivers).base.assumptions);

      if (!outcome.ok) {
        console.log(
          ticker.padEnd(8) +
            "BLOCKED".padEnd(10) +
            "—".padStart(11) +
            "—".padStart(10) +
            "—".padStart(10) +
            "   —   missing: " +
            outcome.missing.map((m) => m.field).join(", "),
        );
        continue;
      }

      const r = outcome.result;
      const severe = r.warnings.filter((w) => w.severity === "severe").map((w) => w.code);
      const other = r.warnings.filter((w) => w.severity !== "severe").map((w) => w.code);

      console.log(
        ticker.padEnd(8) +
          (severe.length ? "FLAGGED" : "OK").padEnd(10) +
          `$${r.impliedSharePrice.toFixed(2)}`.padStart(11) +
          (r.currentPrice !== null ? `$${r.currentPrice.toFixed(2)}` : "—").padStart(10) +
          (r.upside !== null ? `${(r.upside * 100).toFixed(0)}%` : "—").padStart(10) +
          `  ${(r.terminalValueShare * 100).toFixed(0)}%`.padStart(6) +
          "  " +
          [...severe.map((c) => c.toUpperCase()), ...other].join(", "),
      );
    } catch (err) {
      console.log(ticker.padEnd(8) + "ERROR".padEnd(10) + "  " + (err as Error).message);
    }
  }
  console.log("");
}

main();
