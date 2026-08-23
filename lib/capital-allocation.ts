/**
 * Capital allocation: where a company's cash actually went.
 *
 * Six uses of cash, read from the financing and investing sections of the cash
 * flow statement, plus the ratios that make them comparable across companies of
 * different sizes.
 *
 * Everything here resolves through the canonical fact table, so the UI never
 * reaches for an XBRL concept itself and there is one place where each of these
 * is defined. The distinctions that matter are enforced at the concept level in
 * `lib/sec/concepts.ts`:
 *
 *   - Buybacks are cash paid to repurchase stock, not the treasury-stock
 *     movement on the balance sheet, which also captures shares withheld for
 *     employee taxes.
 *   - Dividends are cash paid, not dividends declared and not dividends per
 *     share. A declared dividend is a liability, not an outflow.
 *   - Acquisitions are business combinations, not purchases of securities. A
 *     company parking cash in treasuries is not acquiring anything.
 *   - Debt issuance and repayment combine two disjoint maturity buckets and
 *     fall back to a whole-debt aggregate only when neither reports, so a
 *     filer publishing both is never counted twice.
 *
 * A missing figure stays missing. None of these lines is defaulted to zero:
 * a company that reports no buyback line may have bought nothing back or may
 * simply not have tagged it, and those are different statements.
 */

import { adjustShareCount, type SplitEvent } from "@/lib/corporate-actions";
import type { FactTable, Financials, LineItemKey, Period } from "@/lib/types";

/** The uses of cash this module resolves, in presentation order. */
export const CAPITAL_USES = [
  "capex",
  "buybacks",
  "dividends",
  "acquisitions",
  "debtIssued",
  "debtRepaid",
] as const;

export type CapitalUse = (typeof CAPITAL_USES)[number];

export const CAPITAL_USE_LABELS: Record<CapitalUse, string> = {
  capex: "Capital Expenditures",
  buybacks: "Share Repurchases",
  dividends: "Dividends Paid",
  acquisitions: "Acquisitions",
  debtIssued: "Debt Issued",
  debtRepaid: "Debt Repaid",
};

/**
 * Uses that map directly onto one canonical line item.
 *
 * Debt is absent because it does not: see `resolveDebtFlow`.
 */
const SOURCE: Partial<Record<CapitalUse, LineItemKey>> = {
  capex: "capex",
  buybacks: "buybacks",
  dividends: "dividendsPaid",
  acquisitions: "acquisitions",
};

/** The two disjoint maturity buckets, plus the aggregate that replaces them. */
const DEBT_SOURCES: Record<"debtIssued" | "debtRepaid", {
  longTerm: LineItemKey;
  shortTerm: LineItemKey;
  aggregate: LineItemKey;
}> = {
  debtIssued: {
    longTerm: "debtIssuedLongTerm",
    shortTerm: "debtIssuedShortTerm",
    aggregate: "debtIssuedAggregate",
  },
  debtRepaid: {
    longTerm: "debtRepaidLongTerm",
    shortTerm: "debtRepaidShortTerm",
    aggregate: "debtRepaidAggregate",
  },
};

/**
 * Total debt raised or repaid in a period, without double counting.
 *
 * Filers report this three different ways and the difference matters. Amazon
 * reports long-term and short-term repayments as separate lines and abandoned
 * its aggregate tag years ago; taking the aggregate by priority would have
 * returned a stale partial figure. AT&T reports the aggregate. Summing every
 * matching tag would double count anyone reporting both.
 *
 * So the maturity buckets are summed with each other — they are disjoint parts
 * of one statement — and the aggregate is used only when neither reports.
 *
 * Summing across a missing bucket is deliberate and is not the same as
 * defaulting a missing balance to zero. A cash flow statement is exhaustive:
 * financing lines must reconcile to net financing cash flow, so a company with
 * no short-term borrowing line did not borrow short-term. Only when neither
 * bucket nor the aggregate reports anything is the result unknown.
 */
function resolveDebtFlow(
  facts: FactTable,
  periodKey: string,
  which: "debtIssued" | "debtRepaid",
): number | null {
  const source = DEBT_SOURCES[which];
  const longTerm = readAt(facts, source.longTerm, periodKey);
  const shortTerm = readAt(facts, source.shortTerm, periodKey);

  if (longTerm !== null || shortTerm !== null) return (longTerm ?? 0) + (shortTerm ?? 0);
  return readAt(facts, source.aggregate, periodKey);
}

export const CAPITAL_USE_DESCRIPTIONS: Record<CapitalUse, string> = {
  capex: "Cash paid for property, plant and equipment.",
  buybacks:
    "Cash paid to repurchase common stock. Excludes treasury-stock movements such as shares withheld to cover employee tax obligations.",
  dividends: "Cash dividends actually paid, not dividends declared.",
  acquisitions:
    "Cash paid for business combinations, net of cash acquired where the filer reports it that way. Excludes purchases of securities and other investments.",
  debtIssued:
    "Proceeds from issuing debt. Long-term and short-term borrowings are added together; a whole-debt aggregate is used only when the filer reports neither separately.",
  debtRepaid:
    "Cash used to repay debt. Long-term and short-term repayments are added together; a whole-debt aggregate is used only when the filer reports neither separately.",
};

/** One fiscal year of capital allocation. */
export interface CapitalAllocationYear {
  periodKey: string;
  fiscalYear: number;
  end: string;
  /** Null means the filer did not report the line, never that it spent nothing. */
  uses: Record<CapitalUse, number | null>;
  revenue: number | null;
  /** Capital expenditure as a share of revenue. */
  capexToRevenue: number | null;
  /**
   * Buybacks plus dividends — cash returned to shareholders.
   *
   * Deliberately excludes capex, acquisitions and debt repayment. Those are
   * uses of cash but none of them reaches a shareholder, and including debt
   * repayment in particular would let a leveraged company that returned nothing
   * appear to be returning a great deal.
   *
   * Null unless at least one component is reported; a company reporting
   * dividends and no buyback line returns the dividends rather than nothing.
   */
  capitalReturn: number | null;
  /** Share repurchases ÷ market capitalisation. */
  buybackYield: number | null;
  /** Capital return ÷ market capitalisation. */
  capitalReturnYield: number | null;
}

export interface CapitalAllocation {
  years: CapitalAllocationYear[];
  /**
   * Market capitalisation the yields are struck on, and the date it is from.
   *
   * One current figure is used for every year rather than a historical market
   * cap per year. Historical share counts are available but historical prices
   * for the exact fiscal year end are not reliably so, and mixing a current
   * price with a historical count would be worse than stating one basis
   * plainly. The consequence — that a yield for an older year divides that
   * year's spending by today's value — is disclosed rather than hidden.
   */
  marketCap: number | null;
  marketCapAsOf: string | null;
  /** Uses for which no year reported a figure, so the UI can say why a row is absent. */
  unreported: CapitalUse[];
}

/**
 * The single line item a use was read from, or null when it is composed.
 *
 * Exported so the UI can offer a source link for the traceable rows without
 * restating this mapping. The two debt rows return null: each combines a
 * long-term and a short-term line, and pointing at whichever happens to be
 * larger would misattribute the figure.
 */
export function sourceLineItem(use: CapitalUse): LineItemKey | null {
  return SOURCE[use] ?? null;
}

function readAt(facts: FactTable, key: LineItemKey, periodKey: string): number | null {
  return facts[key]?.[periodKey]?.value ?? null;
}

/**
 * Build the capital-allocation history for a company.
 *
 * Annual periods only. Mixing a quarterly outflow with an annual revenue would
 * produce a capex ratio four times too small, so every ratio here is struck
 * within one fiscal year.
 */
export function buildCapitalAllocation(
  financials: Financials,
  options: { marketCap?: number | null; marketCapAsOf?: string | null; limit?: number } = {},
): CapitalAllocation {
  const periods = financials.annual.slice(-(options.limit ?? 10));
  const marketCap = options.marketCap ?? null;

  const years = periods.map((period): CapitalAllocationYear => {
    const uses = Object.fromEntries(
      CAPITAL_USES.map((use) => {
        const direct = SOURCE[use];
        return [
          use,
          direct
            ? readAt(financials.facts, direct, period.key)
            : resolveDebtFlow(financials.facts, period.key, use as "debtIssued" | "debtRepaid"),
        ];
      }),
    ) as Record<CapitalUse, number | null>;

    const revenue = readAt(financials.facts, "revenue", period.key);

    // Sum only what was reported. Treating an untagged buyback line as zero
    // would report a company as having returned exactly its dividend when the
    // truth is that its repurchases are unknown.
    const returned = [uses.buybacks, uses.dividends].filter((v): v is number => v !== null);
    const capitalReturn = returned.length ? returned.reduce((a, b) => a + b, 0) : null;

    const overMarketCap = (value: number | null) =>
      value === null || marketCap === null || marketCap <= 0 ? null : value / marketCap;

    return {
      periodKey: period.key,
      fiscalYear: period.fiscalYear,
      end: period.end,
      uses,
      revenue,
      capexToRevenue:
        uses.capex === null || revenue === null || revenue <= 0 ? null : uses.capex / revenue,
      capitalReturn,
      buybackYield: overMarketCap(uses.buybacks),
      capitalReturnYield: overMarketCap(capitalReturn),
    };
  });

  return {
    years,
    marketCap,
    marketCapAsOf: options.marketCapAsOf ?? null,
    unreported: CAPITAL_USES.filter((use) => years.every((y) => y.uses[use] === null)),
  };
}

// ---------------------------------------------------------------- share count

/**
 * The three share measures, which are not interchangeable.
 *
 * Basic and diluted weighted averages are periods; shares outstanding is an
 * instant. A buyback late in the year barely moves the weighted average but
 * moves the period-end count in full, so quoting one where the other belongs
 * misstates both the buyback and the per-share figures struck on it.
 */
export const SHARE_MEASURES = ["sharesBasic", "sharesDiluted", "sharesOutstanding"] as const;
export type ShareMeasure = (typeof SHARE_MEASURES)[number];

export const SHARE_MEASURE_LABELS: Record<ShareMeasure, string> = {
  sharesBasic: "Basic Weighted Average",
  sharesDiluted: "Diluted Weighted Average",
  sharesOutstanding: "Shares Outstanding (Period End)",
};

export const SHARE_MEASURE_DESCRIPTIONS: Record<ShareMeasure, string> = {
  sharesBasic:
    "Weighted average shares over the fiscal year, excluding dilution. The denominator of basic EPS.",
  sharesDiluted:
    "Weighted average shares over the fiscal year including dilutive options and restricted stock. The denominator of diluted EPS.",
  sharesOutstanding:
    "Common shares outstanding at the balance sheet date. A point in time, not an average, so it reflects a late-year buyback in full.",
};

export interface ShareCountYear {
  periodKey: string;
  fiscalYear: number;
  end: string;
  /** As filed, on the share basis current at the time. */
  reported: Record<ShareMeasure, number | null>;
  /** Restated onto the current basis, so the series is comparable across splits. */
  adjusted: Record<ShareMeasure, number | null>;
  /** Cumulative split factor applied to this year. 1 when nothing intervened. */
  splitFactor: number;
}

export interface ShareCountChange {
  years: number;
  /** Fractional change over the window, computed from exact values. */
  change: number | null;
  from: number | null;
  to: number | null;
}

export interface ShareCountHistory {
  years: ShareCountYear[];
  /** 1, 3 and 5 year changes in the diluted count, on the adjusted basis. */
  changes: ShareCountChange[];
  /** The same exact windows on the as-filed basis, for explicit presentation comparisons. */
  reportedChanges: ShareCountChange[];
  /** True when any year carries a split factor other than 1. */
  splitAdjusted: boolean;
  /** Whether split history was available at all. */
  splitsKnown: boolean;
}

/** Windows the change table reports, in years. */
const CHANGE_WINDOWS = [1, 3, 5];

function shareCountChanges(diluted: Array<number | null>): ShareCountChange[] {
  // The most recent year that actually reported a count: a trailing gap must
  // not make a five-year change silently measure four years.
  let latestIndex = -1;
  for (let i = diluted.length - 1; i >= 0; i--) {
    if (diluted[i] !== null) {
      latestIndex = i;
      break;
    }
  }

  return CHANGE_WINDOWS.map((window): ShareCountChange => {
    const fromIndex = latestIndex - window;
    const to = latestIndex >= 0 ? diluted[latestIndex] : null;
    const from = fromIndex >= 0 ? diluted[fromIndex] : null;
    return {
      years: window,
      from,
      to,
      change: from === null || to === null || from === 0 ? null : to / from - 1,
    };
  });
}

/**
 * Historical share counts, reported and restated.
 *
 * Changes are computed from the adjusted series and from exact values — never
 * from the rounded figures the table displays, which would turn a 24.804B to
 * 24.514B move into whatever two-decimal strings happen to divide to.
 */
export function buildShareCountHistory(
  financials: Financials,
  splits: SplitEvent[] | null,
  options: { limit?: number } = {},
): ShareCountHistory {
  const periods = financials.annual.slice(-(options.limit ?? 10));

  const years = periods.map((period: Period): ShareCountYear => {
    const reported = Object.fromEntries(
      SHARE_MEASURES.map((measure) => [
        measure,
        readAt(financials.facts, measure, period.key),
      ]),
    ) as Record<ShareMeasure, number | null>;

    const adjustedEntries = SHARE_MEASURES.map((measure) => [
      measure,
      adjustShareCount(reported[measure], splits, period.end).adjusted,
    ]);

    return {
      periodKey: period.key,
      fiscalYear: period.fiscalYear,
      end: period.end,
      reported,
      adjusted: Object.fromEntries(adjustedEntries) as Record<ShareMeasure, number | null>,
      splitFactor: adjustShareCount(1, splits, period.end).factor,
    };
  });

  const changes = shareCountChanges(years.map((year) => year.adjusted.sharesDiluted));
  const reportedChanges = shareCountChanges(years.map((year) => year.reported.sharesDiluted));

  return {
    years,
    changes,
    reportedChanges,
    splitAdjusted: years.some((y) => y.splitFactor !== 1),
    splitsKnown: splits !== null,
  };
}

/**
 * Repurchase spending set against the diluted share count.
 *
 * The two series are presented together and nothing is concluded from them. A
 * company can spend heavily on buybacks and still see its count rise if it is
 * issuing more in compensation than it retires, and whether that is good is a
 * judgement about the business, not a property of the numbers.
 */
export interface BuybackYear {
  fiscalYear: number;
  spend: number | null;
  dilutedShares: number | null;
}

export function buildBuybackHistory(
  allocation: CapitalAllocation,
  shareCounts: ShareCountHistory,
): BuybackYear[] {
  const sharesByYear = new Map(
    shareCounts.years.map((y) => [y.fiscalYear, y.adjusted.sharesDiluted]),
  );
  return allocation.years.map((year) => ({
    fiscalYear: year.fiscalYear,
    spend: year.uses.buybacks,
    dilutedShares: sharesByYear.get(year.fiscalYear) ?? null,
  }));
}
