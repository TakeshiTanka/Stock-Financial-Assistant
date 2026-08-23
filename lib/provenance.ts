/**
 * Provenance: where every number came from.
 *
 * One model serves the whole application — statements, ratios, DCF, and
 * anything added later — rather than a separate shape per surface. It is built
 * on the metadata `lib/sec/normalize.ts` already attaches to every fact (XBRL
 * tag, form, filing date, accession) plus the concept priority list, so almost
 * nothing new has to be stored to answer "where did this come from".
 */

import { CONCEPT_BY_KEY } from "@/lib/sec/concepts";
import type { AdjustmentStatus, SplitEvent } from "@/lib/corporate-actions";
import { formatLineItem } from "@/lib/format";
import type { FactValue, LineItemKey, Period } from "@/lib/types";

/** Broad origin of a value. */
export type InputSource =
  | "reported"
  | "calculated"
  | "marketData"
  | "userEntered"
  | "estimated"
  | "missing";

export const SOURCE_LABELS: Record<InputSource, string> = {
  reported: "Reported",
  calculated: "Calculated",
  marketData: "Market data",
  userEntered: "User entered",
  estimated: "Estimated",
  missing: "Missing",
};

/**
 * How confidently a reported value maps to its concept.
 *
 * `directReported` and `resolvedAlias` are distinguished because a filer using
 * a fallback tag is a weaker match than one using the primary concept, even
 * though both are read straight from a filing. `reconstructed` covers values
 * the normalizer computed — a fourth quarter backed out of an annual total, or
 * a subtotal the filer never tagged.
 */
export type QualityStatus =
  | "directReported"
  | "resolvedAlias"
  | "reconstructed"
  | "restated"
  | "ambiguous"
  | "knownZero"
  | "missing";

export const QUALITY_LABELS: Record<QualityStatus, string> = {
  directReported: "Direct reported",
  resolvedAlias: "Resolved alias",
  reconstructed: "Reconstructed",
  restated: "Restated",
  ambiguous: "Ambiguous",
  knownZero: "Known zero",
  missing: "Missing",
};

/** Compact glyph for table cells, kept to one character so rows stay dense. */
export const QUALITY_MARKS: Record<QualityStatus, string> = {
  directReported: "",
  resolvedAlias: "~",
  reconstructed: "*",
  restated: "R",
  ambiguous: "?",
  knownZero: "0",
  missing: "—",
};

export const QUALITY_DESCRIPTIONS: Record<QualityStatus, string> = {
  directReported: "Read directly from the filing under this concept's primary XBRL tag.",
  resolvedAlias:
    "Read directly from the filing, but under a fallback tag rather than the primary concept. Filers have latitude in tag choice; the value is reported, the mapping is one step removed.",
  reconstructed:
    "Computed by the platform rather than read from a filing — for example a fourth quarter backed out of the annual total, or a subtotal the filer never tagged.",
  restated: "The filer revised this figure in a later filing.",
  ambiguous: "More than one plausible fact matched this period and concept.",
  knownZero: "Reported as zero rather than absent.",
  missing: "No fact was available for this concept and period.",
};

/** Source-aware label for values that do not originate in an SEC filing. */
export function provenanceQualityLabel(entry: Pick<ProvenanceEntry, "source" | "quality">): string {
  if (entry.source === "marketData") return "Market data";
  if (entry.source === "userEntered") return "User entered";
  if (entry.source === "estimated") return "Estimated";
  return QUALITY_LABELS[entry.quality];
}

/** Source-aware tooltip; filing terminology must never describe market observations. */
export function provenanceQualityDescription(entry: Pick<ProvenanceEntry, "source" | "quality">): string {
  if (entry.source === "marketData") {
    return "Observed from a supplementary market-data provider on the displayed market date.";
  }
  if (entry.source === "userEntered") return "Entered by the user rather than sourced from a filing.";
  if (entry.source === "estimated") return "Estimated rather than read directly from a filing.";
  return QUALITY_DESCRIPTIONS[entry.quality];
}

/** The analytical restatement applied to a reported share-denominated input. */
export interface SplitAdjustmentProvenance {
  asOf: string;
  operation: "multiply" | "divide";
  status: AdjustmentStatus;
  factor: number;
  reportedValue: number | null;
  adjustedValue: number | null;
  reportedFormatted: string;
  adjustedFormatted: string;
  splits: SplitEvent[];
}

/** A single traceable value, whatever surface it appears on. */
export interface ProvenanceEntry {
  /** Display name, e.g. "Revenue" or "Risk-free rate". */
  metric: string;
  /** Raw value in engine units, or null when missing. */
  value: number | null;
  /** Preformatted for display, so consumers do not re-decide units. */
  formatted: string;
  unit: "USD" | "shares" | "ratio" | "percent" | "perShare";
  source: InputSource;
  quality: QualityStatus;
  /** Fiscal period label, e.g. "FY2025" or "2026-Q1". */
  period?: string;
  /** Period start, for duration facts. */
  periodStart?: string;
  /** Period end, or observation date for market data. */
  periodEnd?: string;
  /** Date the source filing was submitted. */
  filed?: string;
  form?: string;
  accession?: string;
  /** XBRL concept the figure was read under. */
  concept?: string;
  /** Which tag in the concept's priority list matched, 1-based. */
  resolverRank?: number;
  /** How the concept was resolved, in words. */
  resolverStrategy?: string;
  /** For calculated values, the formula in plain terms. */
  derivation?: string;
  lineItem?: LineItemKey;
  /** EDGAR link when the accession is known. */
  filingUrl?: string;
  /** Present when this input was consumed on a split-adjusted analytical basis. */
  splitAdjustment?: SplitAdjustmentProvenance;
}

/** A calculated value together with the traceable inputs it was built from. */
export interface CalculationLineage {
  metric: string;
  formula: string;
  formatted: string;
  value: number | null;
  /** Fiscal periods the inputs were drawn from, for alignment checking. */
  periods: string[];
  /** True when inputs came from more than one period. */
  periodMismatch: boolean;
  inputs: ProvenanceEntry[];
}

/**
 * Determine how well a fact matched its concept.
 *
 * The normalizer records the tag it used and flags values it computed. Ranking
 * that tag against the concept's priority list recovers whether the filer used
 * the primary concept or a fallback, without storing anything extra.
 */
export function resolveQuality(
  lineItem: LineItemKey | undefined,
  fact: FactValue | undefined,
): { quality: QualityStatus; rank?: number; strategy: string } {
  if (!fact) {
    return { quality: "missing", strategy: "No fact matched this concept and period." };
  }

  if (fact.derived) {
    return {
      quality: "reconstructed",
      strategy: `Computed by the platform: ${fact.derivation?.formula ?? fact.tag}`,
    };
  }

  const concept = lineItem ? CONCEPT_BY_KEY.get(lineItem) : undefined;
  if (!concept) {
    return { quality: "directReported", strategy: `Read from ${fact.tag}` };
  }

  const rank = concept.tags.indexOf(fact.tag);
  if (rank === 0) {
    return {
      quality: "directReported",
      rank: 1,
      strategy: `Primary concept for this line item (${concept.tags.length} candidate${concept.tags.length === 1 ? "" : "s"} considered)`,
    };
  }
  if (rank > 0) {
    return {
      quality: "resolvedAlias",
      rank: rank + 1,
      strategy: `Fallback ${rank + 1} of ${concept.tags.length}; the primary tag ${concept.tags[0]} was not reported for this period`,
    };
  }

  // A tag outside the candidate list means the normalizer merged or annotated
  // it — treated as reported, with the tag shown verbatim.
  return { quality: "directReported", strategy: `Read from ${fact.tag}` };
}

/** EDGAR link for an accession number, when the CIK is known. */
export function filingUrl(cik: string | undefined, accession: string | undefined): string | undefined {
  if (!cik || !accession) return undefined;
  const bare = accession.replace(/-/g, "");
  return `https://www.sec.gov/Archives/edgar/data/${String(Number(cik))}/${bare}/`;
}

/**
 * Build a provenance entry from a normalized SEC fact.
 *
 * The period supplies start and end dates: facts are aligned to periods during
 * normalization, so the period's own span is the correct reporting window.
 */
export function fromFact(
  metric: string,
  fact: FactValue | undefined,
  options: {
    formatted: string;
    unit?: ProvenanceEntry["unit"];
    lineItem?: LineItemKey;
    period?: Period;
    periodLabel?: string;
    cik?: string;
    splitAdjustment?: SplitAdjustmentProvenance;
  },
): ProvenanceEntry {
  const { quality, rank, strategy } = resolveQuality(options.lineItem, fact);
  const isDuration = CONCEPT_BY_KEY.get(options.lineItem as LineItemKey)?.kind === "duration";

  return {
    metric,
    value: fact?.value ?? null,
    formatted: options.formatted,
    unit: options.unit ?? "USD",
    source: fact ? (fact.derived ? "calculated" : "reported") : "missing",
    quality,
    period: options.periodLabel,
    // The fact's own reporting window is authoritative — a period's end is the
    // date facts were aligned to, but the filing states the exact span it
    // covers, which can differ by a few days on a 52/53-week calendar.
    periodStart: isDuration ? (fact?.start ?? options.period?.start) : undefined,
    periodEnd: fact?.end ?? options.period?.end,
    filed: fact?.filed,
    form: fact?.form,
    accession: fact?.accession,
    concept: fact?.tag,
    resolverRank: rank,
    resolverStrategy: strategy,
    derivation: fact?.derived ? (fact.derivation?.formula ?? fact.tag) : undefined,
    lineItem: options.lineItem,
    filingUrl: filingUrl(options.cik, fact?.accession),
    splitAdjustment: options.splitAdjustment,
  };
}

/** Build a two-source audit trail for a quarter reconstructed from YTD facts. */
export function buildDerivedFactLineage(
  metric: string,
  lineItem: LineItemKey,
  fact: FactValue,
  options: { cik?: string } = {},
): CalculationLineage | null {
  if (!fact.derivation) return null;
  const concept = CONCEPT_BY_KEY.get(lineItem);
  const unit =
    concept?.unit === "USD/shares"
      ? "perShare"
      : concept?.unit === "shares"
        ? "shares"
        : "USD";
  const inputs = fact.derivation.inputs.map((input) =>
    fromFact(
      input.label,
      {
        value: input.value,
        tag: input.tag,
        start: input.start,
        end: input.end,
        form: input.form,
        filed: input.filed,
        accession: input.accession,
      },
      {
        formatted: formatLineItem(input.value, concept?.unit),
        unit,
        lineItem,
        periodLabel: input.period,
        cik: options.cik,
      },
    ),
  );
  return {
    metric,
    formula: fact.derivation.formula,
    value: fact.value,
    formatted: formatLineItem(fact.value, concept?.unit),
    periods: fact.derivation.inputs.map((input) => input.period),
    // Different spans are intentional inputs to a YTD subtraction, not an
    // accidental cross-period ratio mismatch.
    periodMismatch: false,
    inputs,
  };
}

/** Build an entry for a value the user supplied, the market gave, or code computed. */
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
    quality:
      value === null ? "missing" : source === "calculated" ? "reconstructed" : "directReported",
    derivation: options.derivation,
    periodEnd: options.asOf,
    period: options.period,
  };
}
