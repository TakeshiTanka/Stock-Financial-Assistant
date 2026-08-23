/**
 * Share-count resolution.
 *
 * Four distinct measures get casually called "shares outstanding", and they are
 * not interchangeable:
 *
 *   - Weighted-average basic — the EPS denominator, excluding dilution.
 *   - Weighted-average diluted — the diluted EPS denominator. A period average,
 *     so it lags a buyback or issuance that happened during the period.
 *   - Period-end common shares outstanding — a balance-sheet instant.
 *   - Cover-page shares outstanding — the dei count stated at filing date, the
 *     most current figure a filer publishes.
 *
 * Historical EPS must use the weighted-average denominator, because that is
 * what the reported EPS was struck on. A per-share valuation wants the most
 * current count, because it is dividing today's equity value. Treating the two
 * as one measure silently values a company on a denominator from up to a year
 * ago, so the resolver states which measure it used and why.
 */

import { adjustShareCount, type SplitEvent } from "@/lib/corporate-actions";
import type { Financials, LineItemKey } from "@/lib/types";
import type { InputSource } from "@/lib/provenance";

export type ShareBasis =
  | "coverPageShares"
  | "periodEndOutstanding"
  | "weightedAverageDiluted"
  | "weightedAverageBasic"
  | "userSupplied";

export const SHARE_BASIS_LABELS: Record<ShareBasis, string> = {
  coverPageShares: "Cover-page shares outstanding",
  periodEndOutstanding: "Period-end shares outstanding",
  weightedAverageDiluted: "Weighted-average diluted shares",
  weightedAverageBasic: "Weighted-average basic shares",
  userSupplied: "User-supplied share count",
};

export interface ResolvedShares {
  value: number | null;
  basis: ShareBasis | null;
  source: InputSource;
  /** Reporting or filing date the count refers to. */
  asOf: string | null;
  /** Fiscal period the count came from. */
  period: string | null;
  /** Why this measure was chosen, and what it costs. */
  rationale: string;
  /** Set when the chosen measure is a compromise the user should know about. */
  caveat?: string;
  /**
   * Set when the count was restated for a split that post-dates its filing.
   *
   * Separate from `caveat`: this is a correction that makes the figure right,
   * not a compromise that makes it approximate.
   */
  splitNote?: string;
}

const MISSING: ResolvedShares = {
  value: null,
  basis: null,
  source: "missing",
  asOf: null,
  period: null,
  rationale:
    "No share count could be established from the filings. The platform checked the cover-page count, period-end shares outstanding, and both weighted-average denominators.",
};

function read(financials: Financials, key: LineItemKey, period: string) {
  const fact = financials.facts[key]?.[period];
  return fact ? { value: fact.value, form: fact.form, filed: fact.filed, end: fact.end } : null;
}

/**
 * Resolve the share count for a per-share valuation.
 *
 * Preference order, most to least current:
 *   1. Cover-page shares outstanding — stated at filing date.
 *   2. Period-end shares outstanding from the latest balance sheet.
 *   3. Weighted-average diluted — a period average, flagged as such.
 *   4. Weighted-average basic — excludes dilution, flagged prominently.
 *
 * Basic shares are never chosen silently: using them understates the
 * denominator and therefore overstates value per share.
 */
export function resolveValuationShares(
  financials: Financials,
  options: {
    latestQuarterKey?: string | null;
    latestAnnualKey?: string | null;
    /**
     * Split history, so a count filed before a split can be moved onto the
     * basis the current share price trades on. Null when unavailable, in which
     * case the reported count stands and the caveat says so.
     */
    splits?: SplitEvent[] | null;
  } = {},
): ResolvedShares {
  const quarterly = options.latestQuarterKey ? `Q:${options.latestQuarterKey}` : null;
  const annual = options.latestAnnualKey ?? null;
  const splits = options.splits ?? null;

  /**
   * Restate a count onto today's basis.
   *
   * Every branch below divides today's equity value by this number, so a split
   * between the reporting date and now would otherwise produce a per-share
   * value wrong by the split factor.
   */
  const onCurrentBasis = (
    value: number,
    asOf: string | null | undefined,
  ): { value: number; note: string | undefined } => {
    if (!asOf) return { value, note: undefined };
    const adjusted = adjustShareCount(value, splits, asOf);
    return {
      value: adjusted.adjusted ?? value,
      note:
        adjusted.status === "adjusted"
          ? `Restated onto the current share basis (cumulative split factor ${adjusted.factor}); as filed the count was ${value.toLocaleString("en-US")}.`
          : undefined,
    };
  };

  // 1. Cover-page count, newest first across all periods it was reported for.
  for (const period of [quarterly, annual]) {
    if (!period) continue;
    const cover = read(financials, "coverPageShares", period);
    if (cover?.value) {
      const restated = onCurrentBasis(cover.value, cover.filed ?? cover.end);
      return {
        value: restated.value,
        splitNote: restated.note,
        basis: "coverPageShares",
        source: "reported",
        asOf: cover.filed ?? cover.end ?? null,
        period: period.replace(/^Q:/, ""),
        rationale:
          "Cover-page shares outstanding, stated as of the filing date. This is the most current count the filer publishes and the appropriate denominator for a per-share valuation.",
      };
    }
  }

  // 2. Period-end balance sheet count.
  for (const period of [quarterly, annual]) {
    if (!period) continue;
    const outstanding = read(financials, "sharesOutstanding", period);
    if (outstanding?.value) {
      const restated = onCurrentBasis(outstanding.value, outstanding.end);
      return {
        value: restated.value,
        splitNote: restated.note,
        basis: "periodEndOutstanding",
        source: "reported",
        asOf: outstanding.end ?? null,
        period: period.replace(/^Q:/, ""),
        rationale:
          "Common shares outstanding at the most recent balance sheet date. It excludes dilution from options and restricted stock.",
        caveat:
          "Excludes potential dilution, so the resulting per-share value is slightly generous.",
      };
    }
  }

  // 3. Weighted-average diluted — an average across the period, not a snapshot.
  for (const period of [annual, quarterly]) {
    if (!period) continue;
    const diluted = read(financials, "sharesDiluted", period);
    if (diluted?.value) {
      const restated = onCurrentBasis(diluted.value, diluted.end);
      return {
        value: restated.value,
        splitNote: restated.note,
        basis: "weightedAverageDiluted",
        source: "reported",
        asOf: diluted.end ?? null,
        period: period.replace(/^Q:/, ""),
        rationale:
          "Weighted-average diluted shares from the income statement, used because no current share count was reported.",
        caveat:
          "This is an average over the reporting period rather than a current count, so it lags any buyback or issuance since.",
      };
    }
  }

  // 4. Basic shares, only with an explicit warning.
  for (const period of [annual, quarterly]) {
    if (!period) continue;
    const basic = read(financials, "sharesBasic", period);
    if (basic?.value) {
      const restated = onCurrentBasis(basic.value, basic.end);
      return {
        value: restated.value,
        splitNote: restated.note,
        basis: "weightedAverageBasic",
        source: "reported",
        asOf: basic.end ?? null,
        period: period.replace(/^Q:/, ""),
        rationale:
          "Weighted-average basic shares, the only denominator this filer reports.",
        caveat:
          "Basic shares exclude all dilution, so the implied per-share value is overstated — treat it as an upper bound.",
      };
    }
  }

  return MISSING;
}
