/**
 * Cross-company period and resolution regression suite.
 *
 *   npx tsx scripts/check-periods.ts [TICKER...]
 *
 * Reports, per company, what the normalizer selected for the annual base year,
 * shares, cash and debt, and asserts the invariants that the Amazon
 * trailing-twelve-month defect violated.
 */
import { loadCompany } from "../lib/company-data";
import { buildAnchor } from "../lib/valuation/inputs";
import { SHARE_BASIS_LABELS } from "../lib/valuation/shares";

const UNIVERSE = [
  "AMZN", // TTM cash flow inside 10-Qs — the defect that motivated this
  "ANET", // profitable technology
  "AAOI", // small-cap, patchy tagging
  "AAPL", // September fiscal year end
  "MSFT", // June fiscal year end
  "JPM", // bank
  "PLD", // REIT
  "CAT", // industrial
  "MRNA", // biotech, collapsed revenue
  "TGT", // 52/53-week retail calendar, February year end
];

const B = (n: number | null) => (n === null ? "      —" : (n / 1e9).toFixed(2).padStart(7) + "B");

async function main() {
  const tickers = process.argv.slice(2).length ? process.argv.slice(2) : UNIVERSE;
  const problems: string[] = [];

  for (const ticker of tickers) {
    try {
      const data = await loadCompany(ticker);
      const fin = data.financials;
      const anchor = buildAnchor(data);
      const latest = fin.annual.at(-1);
      const revenueFact = latest ? fin.facts.revenue?.[latest.key] : undefined;

      console.log(`\n${"=".repeat(78)}`);
      console.log(`${ticker} — ${fin.profile.name}`);
      console.log("=".repeat(78));

      console.log(
        `annual periods : ${fin.annual.length}  (${fin.annual[0]?.key ?? "?"} → ${latest?.key ?? "?"})`,
      );
      console.log(
        `base year      : FY${latest?.fiscalYear} ended ${latest?.end}` +
          `  [first forecast: FY${(latest?.fiscalYear ?? 0) + 1}]`,
      );
      console.log(
        `annual revenue : ${B(revenueFact?.value ?? null)}  ` +
          `${revenueFact?.start ?? "?"} → ${revenueFact?.end ?? "?"}  ` +
          `${revenueFact?.form ?? "?"}  ${revenueFact?.tag ?? "unresolved"}`,
      );
      console.log(
        `shares         : ${anchor.dilutedShares === null ? "—" : (anchor.dilutedShares / 1e9).toFixed(3) + "B"}  ` +
          `${anchor.sharesResolution.basis ? SHARE_BASIS_LABELS[anchor.sharesResolution.basis] : "unresolved"}` +
          `${anchor.sharesResolution.asOf ? ` as of ${anchor.sharesResolution.asOf}` : ""}`,
      );
      if (anchor.sharesResolution.caveat) console.log(`                 caveat: ${anchor.sharesResolution.caveat}`);
      console.log(
        `cash / debt    : ${B(anchor.cashAndInvestments)} / ${B(anchor.totalDebt)}  ` +
          `per ${anchor.balanceSheetForm ?? "?"} dated ${anchor.balanceSheetDate ?? "?"}`,
      );
      console.log(`latest quarter : ${fin.quarterly.at(-1)?.key ?? "—"} ended ${fin.quarterly.at(-1)?.end ?? "—"}`);
      console.log(`classification : ${anchor.classification.label} (${anchor.classification.dcfApplicability})`);

      // ---- invariants -------------------------------------------------------
      for (let i = 1; i < fin.annual.length; i++) {
        const gap = (Date.parse(fin.annual[i].end) - Date.parse(fin.annual[i - 1].end)) / 86_400_000;
        if (gap < 300) {
          problems.push(
            `${ticker}: annual periods ${fin.annual[i - 1].end} and ${fin.annual[i].end} only ${Math.round(gap)} days apart`,
          );
        }
      }
      for (const p of fin.annual) {
        if (Math.abs(p.fiscalYear - Number(p.end.slice(0, 4))) > 1) {
          problems.push(`${ticker}: FY${p.fiscalYear} labelled on a period ending ${p.end}`);
        }
      }
      if (latest && !revenueFact) {
        problems.push(`${ticker}: no annual revenue for the base year ${latest.key}`);
      }
      if (revenueFact?.start && revenueFact?.end) {
        const d = (Date.parse(revenueFact.end) - Date.parse(revenueFact.start)) / 86_400_000;
        if (d < 340 || d > 380) {
          problems.push(`${ticker}: base-year revenue spans ${Math.round(d)} days, not a fiscal year`);
        }
        if (revenueFact.form && !revenueFact.form.startsWith("10-K")) {
          problems.push(`${ticker}: base-year revenue came from a ${revenueFact.form}, not an annual filing`);
        }
      }
    } catch (err) {
      problems.push(`${ticker}: ERROR ${(err as Error).message}`);
      console.log(`\n${ticker}: ERROR ${(err as Error).message}`);
    }
  }

  console.log(`\n${"=".repeat(78)}`);
  if (problems.length) {
    console.log(`${problems.length} INVARIANT FAILURES:`);
    for (const p of problems) console.log(`  ${p}`);
  } else {
    console.log("All period invariants hold across the suite.");
  }
  process.exit(problems.length ? 1 : 0);
}

main();
