import { resolveNetDebt } from "@/lib/metrics";
import type { Financials, LineItemKey, Period } from "@/lib/types";

/**
 * Resolves a single balance-sheet reporting date and reads every capital
 * structure item from it.
 *
 * Previously share count came from the latest 10-Q while debt and cash came
 * from the latest 10-K, so an enterprise value could mix figures up to three
 * quarters apart. Anything entering the equity bridge must come from one
 * snapshot: a company that issued debt or burned cash between the two dates
 * would otherwise produce a bridge that never existed on any balance sheet.
 *
 * Preference order is latest 10-Q, then latest 10-K, matching how an analyst
 * would take the most recent reported position.
 */
export interface BalanceSheetSnapshot {
  /** Period key the figures were read from. */
  periodKey: string;
  /** Period end date, ISO. This is the "as of" date shown in the UI. */
  asOf: string;
  /** "10-Q" or "10-K", whichever supplied the snapshot. */
  form: string;
  fiscalYear: number;
  fiscalPeriod: string;
  cash: number | null;
  shortTermInvestments: number | null;
  shortTermDebt: number | null;
  longTermDebt: number | null;
  minorityInterest: number | null;
  totalEquity: number | null;
  sharesOutstanding: number | null;
  /** Total debt, or null when neither debt component is reported. */
  totalDebt: number | null;
  /**
   * How `totalDebt` was established.
   *
   * `knownZero` means the filer reports no debt anywhere in its annual filings
   * and its balance sheet is otherwise complete — an affirmative finding of no
   * debt, not an absence of data. Distinguished from `missing` so the equity
   * bridge can proceed for a debt-free company while still refusing to guess
   * when debt is genuinely unresolved.
   */
  debtStatus: "reported" | "knownZero" | "missing";
  /**
   * Reporting date the debt figures came from. Equals `asOf` unless debt had to
   * be carried forward from an earlier filing that reported it.
   */
  debtAsOf: string;
  /** Form the debt figures came from. */
  debtForm: string;
  /** Cash plus short-term investments, or null when neither is reported. */
  cashAndInvestments: number | null;
  /** Total debt less cash. Negative means net cash. Null when either side is unknown. */
  netDebt: number | null;
}

/** Items that must be present for a period to qualify as a usable snapshot. */
const REQUIRED: LineItemKey[] = ["totalEquity"];

/**
 * Whether a period carries enough of the capital structure to bridge enterprise
 * value to equity value.
 *
 * Interim filings tag far fewer concepts than annual ones: Caterpillar and
 * Target both report debt in their 10-K and omit it from the 10-Q. Accepting
 * the newest filing regardless left those companies with no debt at all and
 * blocked their valuation, so a snapshot must actually contain the bridge to
 * qualify — otherwise the search falls through to the last annual filing, which
 * is older but complete.
 *
 * A company that genuinely carries no debt is distinguished from one whose
 * filing simply omits the tag: if the balance sheet is otherwise complete
 * (assets and liabilities both reported), an absent debt line is evidence of no
 * debt rather than of missing data.
 */
function carriesCapitalStructure(get: (key: LineItemKey) => number | null): boolean {
  // Only cash is required to anchor the snapshot. Debt is resolved separately,
  // either as an affirmative zero for a debt-free filer or by carrying the last
  // reported balance forward with its own date, so a filing that omits the debt
  // breakdown no longer disqualifies its fresher cash and equity.
  return get("cashAndEquivalents") !== null || get("shortTermInvestments") !== null;
}

function readAt(
  financials: Financials,
  period: Period,
  prefix: string,
  filerReportsDebt: boolean,
): BalanceSheetSnapshot | null {
  const get = (key: LineItemKey) => financials.facts[key]?.[`${prefix}${period.key}`]?.value ?? null;

  if (REQUIRED.some((key) => get(key) === null)) return null;
  if (!carriesCapitalStructure(get)) return null;

  const cash = get("cashAndEquivalents");
  const shortTermInvestments = get("shortTermInvestments");
  const shortTermDebt = get("shortTermDebt");
  const longTermDebt = get("longTermDebt");

  // One shared formula with the ratio series, so a company can never show net
  // cash in its valuation and a dash on its overview.
  const resolved = resolveNetDebt({ get, filerReportsDebt });
  const { totalDebt, cash: cashAndInvestments } = resolved;
  const debtStatus = resolved.status;

  return {
    debtStatus,
    debtAsOf: period.end,
    debtForm: financials.facts.totalEquity?.[`${prefix}${period.key}`]?.form ?? (prefix ? "10-Q" : "10-K"),
    periodKey: period.key,
    asOf: period.end,
    form: financials.facts.totalEquity?.[`${prefix}${period.key}`]?.form ?? (prefix ? "10-Q" : "10-K"),
    fiscalYear: period.fiscalYear,
    fiscalPeriod: period.fiscalPeriod,
    cash,
    shortTermInvestments,
    shortTermDebt,
    longTermDebt,
    minorityInterest: get("minorityInterest"),
    totalEquity: get("totalEquity"),
    sharesOutstanding: get("sharesOutstanding"),
    totalDebt,
    cashAndInvestments,
    netDebt: resolved.netDebt,
  };
}

function reportsDebtInAnnualFilings(financials: Financials): boolean {
  return financials.annual.slice(-3).some(
    (period) =>
      financials.facts.totalDebt?.[period.key] !== undefined ||
      financials.facts.shortTermDebt?.[period.key] !== undefined ||
      financials.facts.longTermDebt?.[period.key] !== undefined,
  );
}

/**
 * Resolve one reporting-date balance sheet without carrying future or older
 * values into it. Quarterly analysis uses this strict point-in-time form so
 * cash, debt, and net debt always describe the same quarter end.
 */
export function balanceSheetAt(
  financials: Financials,
  period: Period,
  quarterly: boolean,
): BalanceSheetSnapshot | null {
  return readAt(
    financials,
    period,
    quarterly ? "Q:" : "",
    reportsDebtInAnnualFilings(financials),
  );
}

/**
 * The most recent usable balance sheet, preferring the latest quarter.
 *
 * Returns null only when no period carries even shareholders' equity, which in
 * practice means the filer has no usable balance sheet at all.
 */
/** Every reporting date, newest first, paired with its fact-key prefix. */
function periodsNewestFirst(financials: Financials): Array<{ period: Period; prefix: string }> {
  return [
    ...financials.quarterly.map((period) => ({ period, prefix: "Q:" })),
    ...financials.annual.map((period) => ({ period, prefix: "" })),
  ].sort((a, b) => Date.parse(b.period.end) - Date.parse(a.period.end));
}

/**
 * The most recent usable balance sheet.
 *
 * Cash and debt are resolved independently, because their availability differs
 * and a single all-or-nothing snapshot serves neither case well. Caterpillar
 * reports debt only in its 10-K while its 10-Q carries fresher cash; Elite
 * Express repaid its loans, so its newest quarter has no debt line at all but
 * holds cash seventy times larger than the prior quarter. Insisting on one
 * period forced a choice between stale cash and absent debt.
 *
 * Each component therefore carries its own reporting date, and the snapshot
 * records whether they came from the same filing so the UI can disclose a gap
 * rather than implying figures coexisted on one balance sheet.
 */
export function latestBalanceSheet(financials: Financials): BalanceSheetSnapshot | null {
  const candidates = periodsNewestFirst(financials);

  // Whether this filer carries debt at all, judged from its annual filings,
  // which tag far more completely than interim ones.
  const filerReportsDebt = reportsDebtInAnnualFilings(financials);

  // The primary snapshot is the newest date carrying equity and cash.
  let base: BalanceSheetSnapshot | null = null;
  for (const { period, prefix } of candidates) {
    const snapshot = readAt(financials, period, prefix, filerReportsDebt);
    if (snapshot) {
      base = snapshot;
      break;
    }
  }
  if (!base) return null;
  if (base.debtStatus !== "missing") return base;

  // Debt was not determinable at that date. Rather than discarding the fresh
  // snapshot, carry the most recently reported debt forward and disclose its
  // own date — an older debt balance against current cash is far closer to the
  // truth than months-old cash, and both dates are shown.
  for (const { period, prefix } of candidates) {
    // Carry-forward is backward-looking only. A later filing that happens to
    // omit cash cannot donate a future debt balance to an older cash snapshot.
    if (period.end > base.asOf) continue;
    const key = `${prefix}${period.key}`;
    const aggregate = financials.facts.totalDebt?.[key]?.value ?? null;
    const shortTerm = financials.facts.shortTermDebt?.[key]?.value ?? null;
    const longTerm = financials.facts.longTermDebt?.[key]?.value ?? null;
    if (aggregate === null && shortTerm === null && longTerm === null) continue;

    const get = (lineItem: LineItemKey) => financials.facts[lineItem]?.[key]?.value ?? null;
    const totalDebt = resolveNetDebt({ get, filerReportsDebt }).totalDebt;
    if (totalDebt === null) continue;
    return {
      ...base,
      shortTermDebt: shortTerm,
      longTermDebt: longTerm,
      totalDebt,
      debtStatus: "reported",
      debtAsOf: period.end,
      debtForm: period.fiscalPeriod === "FY" ? "10-K" : "10-Q",
      netDebt: base.cashAndInvestments === null ? null : totalDebt - base.cashAndInvestments,
    };
  }

  return base;
}
