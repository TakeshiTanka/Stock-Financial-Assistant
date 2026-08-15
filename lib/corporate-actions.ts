/**
 * Stock splits and the analytical adjustment they require.
 *
 * This layer sits *after* canonical financial resolution, never inside SEC
 * ingestion. Raw XBRL facts are what the company reported on the day it
 * reported them and are never rewritten; an adjusted value is a separate,
 * derived representation carrying its own provenance.
 *
 * Direction matters and is easy to invert. A 4-for-1 split turns one old share
 * into four new ones, so a share count reported before that split must be
 * *multiplied* by four to sit on today's basis, and a per-share figure from the
 * same period must be *divided* by four. Reverse splits carry a factor below
 * one and fall out of the same arithmetic without a special case.
 */

/** A split as reported by the market-data provider. */
export interface SplitEvent {
  /** Effective date, ISO. Values reported before this date need adjusting. */
  date: string;
  numerator: number;
  denominator: number;
  /** numerator ÷ denominator. 4-for-1 → 4; 1-for-10 reverse → 0.1. */
  factor: number;
  source: string;
}

export type AdjustmentStatus =
  /** No split occurred after the period, so reported equals adjusted. */
  | "noAdjustment"
  /** One or more splits applied. */
  | "adjusted"
  /** Split history could not be retrieved; the reported value stands alone. */
  | "unavailable";

/** A reported value alongside its analytical, split-adjusted counterpart. */
export interface AdjustedValue {
  /** Exactly as filed. Never modified. */
  reported: number | null;
  /** Restated onto the current share basis. */
  adjusted: number | null;
  /** Cumulative factor applied. 1 when no split intervened. */
  factor: number;
  status: AdjustmentStatus;
  /** The splits that produced the factor, newest first. */
  splits: SplitEvent[];
}

/**
 * Cumulative factor converting a value reported as of `asOf` onto today's basis.
 *
 * Only splits effective *after* the reporting date matter: a split that already
 * happened is embedded in what the company reported. Multiple splits compound,
 * so NVIDIA's 4-for-1 in 2021 followed by 10-for-1 in 2024 gives a pre-2021
 * figure a factor of 40.
 *
 * Returns 1 when nothing intervened, which makes the adjustment a no-op rather
 * than a special case at every call site.
 */
export function cumulativeSplitFactor(splits: SplitEvent[], asOf: string): number {
  const cutoff = Date.parse(`${asOf}T00:00:00Z`);
  if (!Number.isFinite(cutoff)) return 1;

  return splits
    .filter((split) => Date.parse(`${split.date}T00:00:00Z`) > cutoff)
    .reduce((product, split) => product * split.factor, 1);
}

/** Splits effective after the given date, newest first, for provenance. */
export function splitsAfter(splits: SplitEvent[], asOf: string): SplitEvent[] {
  const cutoff = Date.parse(`${asOf}T00:00:00Z`);
  if (!Number.isFinite(cutoff)) return [];
  return splits
    .filter((split) => Date.parse(`${split.date}T00:00:00Z`) > cutoff)
    .sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Restate a share count onto the current basis.
 *
 * Counts scale *with* the split: more shares after a forward split.
 */
export function adjustShareCount(
  reported: number | null,
  splits: SplitEvent[] | null,
  asOf: string,
): AdjustedValue {
  return applyAdjustment(reported, splits, asOf, (value, factor) => value * factor);
}

/**
 * Restate a per-share figure onto the current basis.
 *
 * Per-share amounts scale *inversely*: the same earnings spread over more
 * shares is a smaller figure per share.
 */
export function adjustPerShare(
  reported: number | null,
  splits: SplitEvent[] | null,
  asOf: string,
): AdjustedValue {
  return applyAdjustment(reported, splits, asOf, (value, factor) => value / factor);
}

function applyAdjustment(
  reported: number | null,
  splits: SplitEvent[] | null,
  asOf: string,
  transform: (value: number, factor: number) => number,
): AdjustedValue {
  // Without split history the reported figure is all there is. Presenting it as
  // "adjusted" would assert something unverified, so the status says so.
  if (splits === null) {
    return { reported, adjusted: reported, factor: 1, status: "unavailable", splits: [] };
  }

  const applicable = splitsAfter(splits, asOf);
  const factor = applicable.reduce((product, split) => product * split.factor, 1);

  return {
    reported,
    adjusted: reported === null ? null : transform(reported, factor),
    factor,
    status: applicable.length ? "adjusted" : "noAdjustment",
    splits: applicable,
  };
}

/** Human-readable description of the applied factor, for provenance. */
export function describeAdjustment(value: AdjustedValue): string {
  if (value.status === "unavailable") return "Split history unavailable; value as reported.";
  if (value.status === "noAdjustment") return "No split occurred after this period.";

  const events = value.splits
    .map((s) => `${s.numerator}-for-${s.denominator} on ${s.date}`)
    .join(", ");
  return `Restated onto the current share basis using ${events} (cumulative factor ${value.factor}).`;
}
