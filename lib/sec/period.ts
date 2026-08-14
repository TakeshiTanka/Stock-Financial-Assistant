/**
 * Canonical reporting-period classification.
 *
 * XBRL facts carry a start and end date but nothing that directly says "this is
 * a fiscal year". Duration alone is not enough to tell: Amazon presents
 * trailing-twelve-month operating cash flow inside its 10-Qs, so a 364-day fact
 * can be either a fiscal year or a rolling window ending mid-year. Classifying
 * on duration alone silently admitted those rolling windows as fiscal years,
 * which corrupted the entire annual series.
 *
 * The rule this module enforces: a duration fact is a fiscal year only when the
 * filing it came from is an annual report *about* that period — form 10-K with
 * fiscal period FY. Everything else of similar length is a trailing window.
 */

/** How a fact's reporting context should be interpreted. */
export type PeriodType =
  /** A complete fiscal year, reported as such on an annual filing. */
  | "annual"
  /** A discrete three-month quarter. */
  | "quarter"
  /** Cumulative from the fiscal year start — six or nine months. */
  | "ytd"
  /** A rolling ~12-month window that is not the fiscal year. */
  | "trailingTwelveMonths"
  /** A point-in-time balance, with no duration. */
  | "instant"
  /** A duration that matches no recognized reporting convention. */
  | "unknown";

/** The canonical description of when a fact applies. */
export interface ReportingPeriod {
  startDate?: string;
  endDate: string;
  durationDays?: number;
  fiscalYear?: number;
  fiscalPeriod?: "FY" | "Q1" | "Q2" | "Q3" | "Q4";
  form?: string;
  frame?: string;
  accessionNumber?: string;
  periodType: PeriodType;
}

/** Minimal shape a classifiable fact must expose. */
export interface ClassifiableFact {
  start?: string;
  end: string;
  form?: string;
  fp?: string;
  fy?: number;
  frame?: string;
  accn?: string;
}

const DAY_MS = 86_400_000;

export function toTime(iso: string): number {
  // Plain yyyy-mm-dd parsed as UTC, so local timezone cannot shift a period end
  // across a day boundary and break the matching windows.
  return Date.parse(`${iso}T00:00:00Z`);
}

export function daysBetween(a: string, b: string): number {
  return Math.abs(toTime(b) - toTime(a)) / DAY_MS;
}

export function durationDays(fact: ClassifiableFact): number | null {
  if (!fact.start || !fact.end) return null;
  return (toTime(fact.end) - toTime(fact.start)) / DAY_MS;
}

/** Duration windows, wide enough for 52/53-week calendars. */
export const WINDOWS = {
  quarter: { min: 80, max: 100 },
  halfYear: { min: 170, max: 195 },
  threeQuarters: { min: 260, max: 285 },
  year: { min: 340, max: 380 },
} as const;

function inWindow(days: number, w: { min: number; max: number }): boolean {
  return days >= w.min && days <= w.max;
}

function isAnnualFiling(fact: ClassifiableFact): boolean {
  // 10-K, 10-K/A and 10-KSB all report a fiscal year. 20-F and 40-F are foreign
  // annual reports; they are accepted here so the classifier stays general even
  // though the rest of the platform is US-domestic.
  return /^(10-K|20-F|40-F)/.test(fact.form ?? "");
}

function isInterimFiling(fact: ClassifiableFact): boolean {
  return /^10-Q/.test(fact.form ?? "");
}

/**
 * Classify a single fact's reporting context.
 *
 * `fiscalYearStart`, when supplied, is the day after the previous fiscal year
 * end. It distinguishes a genuine year-to-date figure (which begins there) from
 * a rolling window of the same length that does not.
 */
export function classifyFact(
  fact: ClassifiableFact,
  options: { fiscalYearStartFor?: (end: string) => string | null } = {},
): ReportingPeriod {
  const base: ReportingPeriod = {
    startDate: fact.start,
    endDate: fact.end,
    fiscalYear: fact.fy,
    fiscalPeriod: (fact.fp as ReportingPeriod["fiscalPeriod"]) ?? undefined,
    form: fact.form,
    frame: fact.frame,
    accessionNumber: fact.accn,
    periodType: "unknown",
  };

  if (!fact.start) return { ...base, periodType: "instant" };

  const days = durationDays(fact);
  if (days === null || days <= 0) return base;
  base.durationDays = days;

  if (inWindow(days, WINDOWS.year)) {
    // The decisive test. A twelve-month span is the fiscal year only when the
    // filing reporting it is the annual report for that year. The same span on
    // a 10-Q is a trailing-twelve-month presentation.
    if (isAnnualFiling(fact) && (fact.fp === "FY" || fact.fp === undefined)) {
      return { ...base, periodType: "annual" };
    }
    return { ...base, periodType: "trailingTwelveMonths" };
  }

  if (inWindow(days, WINDOWS.quarter)) return { ...base, periodType: "quarter" };

  if (inWindow(days, WINDOWS.halfYear) || inWindow(days, WINDOWS.threeQuarters)) {
    // Six and nine month spans are year-to-date only if they begin at the
    // fiscal year start. A six-month window starting mid-year is a rolling
    // figure and must not feed quarterly differencing.
    const expectedStart = options.fiscalYearStartFor?.(fact.end) ?? null;
    if (expectedStart && daysBetween(fact.start, expectedStart) <= 10) {
      return { ...base, periodType: "ytd" };
    }
    if (!expectedStart && isInterimFiling(fact)) {
      // Without a known fiscal calendar, an interim filing's multi-quarter span
      // is far more likely year-to-date than rolling.
      return { ...base, periodType: "ytd" };
    }
    return { ...base, periodType: "unknown" };
  }

  return base;
}

/**
 * Derive the fiscal calendar from confirmed annual period ends.
 *
 * Returns a function giving the fiscal year start for any date — the day after
 * the most recent annual end that precedes it. Used to tell year-to-date facts
 * from rolling ones.
 */
export function fiscalCalendar(annualEnds: string[]): (end: string) => string | null {
  const sorted = [...annualEnds].sort((a, b) => toTime(a) - toTime(b));

  return (end: string) => {
    const target = toTime(end);
    let previous: string | null = null;
    for (const candidate of sorted) {
      if (toTime(candidate) < target) previous = candidate;
      else break;
    }
    if (!previous) return null;
    return new Date(toTime(previous) + DAY_MS).toISOString().slice(0, 10);
  };
}

/** True when the fact is usable as evidence of a fiscal year end. */
export function isAnnualPeriodFact(fact: ClassifiableFact): boolean {
  return classifyFact(fact).periodType === "annual";
}
