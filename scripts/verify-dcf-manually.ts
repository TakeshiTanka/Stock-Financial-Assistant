/**
 * Independent hand-check of the DCF engine against a real company.
 *
 *   npx tsx scripts/verify-dcf-manually.ts AAPL
 *
 * Rebuilds the whole model with separate arithmetic written out longhand, then
 * compares against `runDcf`. It deliberately does not import the engine's math —
 * only its inputs — so a formula error in `dcf.ts` shows up as a mismatch rather
 * than being reproduced identically on both sides.
 */
import { loadCompany } from "../lib/company-data";
import { runDcf } from "../lib/valuation/dcf";
import { buildAnchor, buildHistory, deriveDefaults } from "../lib/valuation/inputs";
import { buildScenarios } from "../lib/valuation/scenarios";

const money = (n: number) => (n / 1e9).toFixed(4).padStart(14) + "B";

async function main() {
  const ticker = (process.argv[2] ?? "AAPL").toUpperCase();
  const data = await loadCompany(ticker);
  const anchor = buildAnchor(data);
  const history = buildHistory(data.financials, 5);
  const { assumptions: drivers } = deriveDefaults(history);
  const scenario = buildScenarios(drivers).base;
  const a = scenario.assumptions;

  console.log(`\n${anchor.companyName} (${ticker}) — manual recomputation\n${"=".repeat(72)}`);
  console.log(`base revenue    ${money(anchor.baseRevenue!)}   FY${anchor.baseFiscalYear}`);
  console.log(`net debt        ${money(anchor.netDebt!)}`);
  console.log(`diluted shares  ${(anchor.dilutedShares! / 1e9).toFixed(4)}B`);
  console.log(`WACC ${(a.wacc * 100).toFixed(4)}%   terminal g ${(a.terminalGrowth * 100).toFixed(4)}%\n`);

  // ---- longhand model, no engine involvement --------------------------------
  let revenue = anchor.baseRevenue!;
  let pvSum = 0;
  let lastUfcf = 0;
  let lastDf = 0;

  console.log("year    revenue          ebit         nopat          ufcf            pv");
  for (let t = 1; t <= a.years.length; t++) {
    const y = a.years[t - 1];
    const priorRevenue = revenue;

    revenue = priorRevenue * (1 + y.revenueGrowth);
    const ebit = revenue * y.operatingMargin;
    const taxes = ebit > 0 ? ebit * y.taxRate : 0;
    const nopat = ebit - taxes;
    const da = revenue * y.daPctRevenue;
    const capex = revenue * y.capexPctRevenue;
    const dNwc = (revenue - priorRevenue) * y.nwcPctRevenueChange;
    const ufcf = nopat + da - capex - dNwc;

    // Discount factor written out as repeated division rather than Math.pow, so
    // an exponent-off-by-one in the engine would not be mirrored here.
    let df = 1;
    for (let i = 0; i < t; i++) df = df / (1 + a.wacc);

    const pv = ufcf * df;
    pvSum += pv;
    lastUfcf = ufcf;
    lastDf = df;

    console.log(
      `  ${t}  ${money(revenue)} ${money(ebit)} ${money(nopat)} ${money(ufcf)} ${money(pv)}`,
    );
  }

  const tv = (lastUfcf * (1 + a.terminalGrowth)) / (a.wacc - a.terminalGrowth);
  const pvTv = tv * lastDf;
  const ev = pvSum + pvTv;
  const equity = ev - anchor.netDebt! - (anchor.minorityInterest ?? 0);
  const implied = equity / anchor.dilutedShares!;

  console.log(`\nPV of forecast  ${money(pvSum)}`);
  console.log(`terminal value  ${money(tv)}`);
  console.log(`PV of TV        ${money(pvTv)}`);
  console.log(`enterprise val  ${money(ev)}`);
  console.log(`equity value    ${money(equity)}`);
  console.log(`implied price   $${implied.toFixed(6)}`);

  // ---- compare against the engine ------------------------------------------
  const outcome = runDcf(anchor, a);
  if (!outcome.ok) {
    console.log(`\nENGINE REFUSED: ${outcome.missing.map((m) => m.label).join(", ")}`);
    process.exit(1);
  }
  const r = outcome.result;

  const checks: Array<[string, number, number]> = [
    ["PV of forecast", pvSum, r.pvOfForecast],
    ["terminal value", tv, r.terminalValue],
    ["PV of terminal", pvTv, r.pvOfTerminalValue],
    ["enterprise value", ev, r.enterpriseValue],
    ["equity value", equity, r.equityValue],
    ["implied price", implied, r.impliedSharePrice],
  ];

  console.log(`\n${"=".repeat(72)}\ncomparison against engine`);
  let worst = 0;
  for (const [label, manual, engine] of checks) {
    const drift = Math.abs(manual - engine) / (Math.abs(engine) || 1);
    worst = Math.max(worst, drift);
    console.log(
      `  ${drift < 1e-9 ? "MATCH" : "DIFF "}  ${label.padEnd(18)} manual ${manual.toFixed(4)}  engine ${engine.toFixed(4)}`,
    );
  }

  console.log(`\nworst relative difference: ${worst.toExponential(3)}`);
  process.exit(worst < 1e-9 ? 0 : 1);
}

main();
