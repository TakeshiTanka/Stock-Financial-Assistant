/**
 * Provenance for valuation inputs.
 *
 * A shared vocabulary for "where did this number come from", used by the WACC
 * engine and the DCF input audit trail. Kept deliberately small: it reuses the
 * metadata `lib/sec/normalize.ts` already attaches to every fact (tag, form,
 * filing date, accession) rather than introducing a parallel record of it.
 */

import type { FactValue, LineItemKey } from "@/lib/types";

export type InputSource =
  /** Read directly from an SEC filing. */
  | "reported"
  /** Derived from reported figures by a documented formula. */
  | "calculated"
  /** From the market data feed. */
  | "marketData"
  /** Typed in by the user. */
  | "userEntered"
  /** A stated stand-in, never a silent one. */
  | "estimated"
  /** Not available from any wired source. */
  | "missing";

export const SOURCE_LABELS: Record<InputSource, string> = {
  reported: "Reported",
  calculated: "Calculated",
  marketData: "Market data",
  userEntered: "User entered",
  estimated: "Estimated",
  missing: "Missing",
};

/** One row of the input audit trail. */
export interface ProvenanceEntry {
  /** Display name, e.g. "Revenue" or "Risk-free rate". */
  metric: string;
  /** Raw value in engine units, or null when missing. */
  value: number | null;
  /** Preformatted for display, so the table does not re-decide units. */
  formatted: string;
  unit: "USD" | "shares" | "ratio" | "percent" | "perShare";
  source: InputSource;
  /** Fiscal period label, e.g. "FY2025" or "Q3 2026". */
  period?: string;
  /** Reporting or observation date, ISO. */
  asOf?: string;
  /** SEC form the figure was reported on. */
  form?: string;
  accession?: string;
  /** XBRL concept, when the figure traces to one. */
  concept?: string;
  /** For calculated values, the formula in plain terms. */
  derivation?: string;
  lineItem?: LineItemKey;
}

/**
 * Build a provenance entry from a normalized SEC fact, carrying through the
 * tag, form, filing date and accession the normalizer already recorded.
 */
export function fromFact(
  metric: string,
  fact: FactValue | undefined,
  options: {
    period?: string;
    unit?: ProvenanceEntry["unit"];
    formatted: string;
    lineItem?: LineItemKey;
  },
): ProvenanceEntry {
  if (!fact) {
    return {
      metric,
      value: null,
      formatted: "—",
      unit: options.unit ?? "USD",
      source: "missing",
      period: options.period,
      lineItem: options.lineItem,
    };
  }

  return {
    metric,
    value: fact.value,
    formatted: options.formatted,
    unit: options.unit ?? "USD",
    // The normalizer marks values it computed rather than read.
    source: fact.derived ? "calculated" : "reported",
    period: options.period,
    asOf: fact.filed,
    form: fact.form,
    accession: fact.accession,
    concept: fact.tag,
    derivation: fact.derived ? fact.tag : undefined,
    lineItem: options.lineItem,
  };
}

/** Build an entry for a value the user supplied or the engine computed. */
export function fromValue(
  metric: string,
  value: number | null,
  source: InputSource,
  options: {
    formatted: string;
    unit?: ProvenanceEntry["unit"];
    derivation?: string;
    asOf?: string;
    period?: string;
  },
): ProvenanceEntry {
  return {
    metric,
    value,
    formatted: options.formatted,
    unit: options.unit ?? "USD",
    source: value === null ? "missing" : source,
    derivation: options.derivation,
    asOf: options.asOf,
    period: options.period,
  };
}
