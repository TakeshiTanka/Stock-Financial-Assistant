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
function carriesCapitalStructure(
  get: (key: LineItemKey) => number | null,
  filerReportsDebt: boolean,
): boolean {
  const hasCash = get("cashAndEquivalents") !== null || get("shortTermInvestments") !== null;
  if (!hasCash) return false;

  const hasDebt = get("shortTermDebt") !== null || get("longTermDebt") !== null;
  if (hasDebt) return true;

  // Absent debt means no debt only for a filer that reports none annually.
  // Caterpillar and Target both tag debt in the 10-K and omit it from the 10-Q
  // while still reporting total assets and liabilities, so completeness of the
  // balance sheet is not evidence either way — the annual filings are.
  return !filerReportsDebt;
}

function readAt(
  financials: Financials,
  period: Period,
  prefix: string,
  filerReportsDebt: boolean,
): BalanceSheetSnapshot | null {
  const get = (key: LineItemKey) => financials.facts[key]?.[`${prefix}${period.key}`]?.value ?? null;

  if (REQUIRED.some((key) => get(key) === null)) return null;
  if (!carriesCapitalStructure(get, filerReportsDebt)) return null;

  const cash = get("cashAndEquivalents");
  const shortTermInvestments = get("shortTermInvestments");
  const shortTermDebt = get("shortTermDebt");
  const longTermDebt = get("longTermDebt");

  // A component absent from the filing is not a component equal to zero. Debt
  // and cash each collapse to null only when neither of their parts is reported;
  // a filer with long-term debt and no short-term line genuinely has none.
  const totalDebt =
    shortTermDebt === null && longTermDebt === null ? null : (shortTermDebt ?? 0) + (longTermDebt ?? 0);
  const cashAndInvestments =
    cash === null && shortTermInvestments === null ? null : (cash ?? 0) + (shortTermInvestments ?? 0);

  return {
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
    netDebt: totalDebt === null || cashAndInvestments === null ? null : totalDebt - cashAndInvestments,
  };
}

/**
 * The most recent usable balance sheet, preferring the latest quarter.
 *
 * Returns null only when no period carries even shareholders' equity, which in
 * practice means the filer has no usable balance sheet at all.
 */
export function latestBalanceSheet(financials: Financials): BalanceSheetSnapshot | null {
  // Whether this filer carries debt at all, judged from its annual filings,
  // which tag far more completely than interim ones.
  const filerReportsDebt = financials.annual.slice(-3).some(
    (p) =>
      financials.facts.shortTermDebt?.[p.key] !== undefined ||
      financials.facts.longTermDebt?.[p.key] !== undefined,
  );

  for (const period of [...financials.quarterly].reverse()) {
    const snapshot = readAt(financials, period, "Q:", filerReportsDebt);
    if (snapshot) return snapshot;
  }
  for (const period of [...financials.annual].reverse()) {
    const snapshot = readAt(financials, period, "", filerReportsDebt);
    if (snapshot) return snapshot;
  }
  return null;
}

/** Whole days between a balance-sheet date and a price date. */
export function stalenessDays(asOf: string, against: Date = new Date()): number {
  const asOfMs = Date.parse(`${asOf}T00:00:00Z`);
  if (!Number.isFinite(asOfMs)) return 0;
  return Math.max(0, Math.round((against.getTime() - asOfMs) / 86_400_000));
}
