/**
 * Builds calculation lineage for derived metrics.
 *
 * Sits between `lib/metrics.ts` (which knows the formulas) and the provenance
 * model (which knows how to describe a source), so neither has to know about
 * the other and the UI has to know about neither.
 */

import { formatLineItem, formatMetric } from "@/lib/format";
import { computeMetricWithLineage, type MetricDef, type SplitBasis } from "@/lib/metrics";
import { fromFact, type CalculationLineage } from "@/lib/provenance";
import { CONCEPT_BY_KEY } from "@/lib/sec/concepts";
import type { FactTable, Period } from "@/lib/types";

/**
 * Describe how a metric arrived at its value for one period.
 *
 * The formula text comes from the metric definition rather than being restated
 * here, so there is exactly one place a formula is written down.
 */
export function buildMetricLineage(
  metric: MetricDef,
  facts: FactTable,
  period: Period,
  previousPeriod: Period | null,
  basis: SplitBasis,
  options: { quarterly?: boolean; cik?: string } = {},
): CalculationLineage {
  const prefix = options.quarterly ? "Q:" : "";
  const periodKey = `${prefix}${period.key}`;
  const previousKey = previousPeriod ? `${prefix}${previousPeriod.key}` : null;

  const { value, reads } = computeMetricWithLineage(metric, facts, periodKey, previousKey, basis);

  const labelFor = (key: string) => (key === periodKey ? period : previousPeriod);

  const inputs = reads.map((read) => {
    const concept = CONCEPT_BY_KEY.get(read.lineItem);
    const readPeriod = labelFor(read.period);
    const periodLabel = readPeriod
      ? readPeriod.fiscalPeriod === "FY"
        ? `FY${readPeriod.fiscalYear}`
        : readPeriod.key
      : read.period;

    const unit =
      concept?.unit === "USD/shares"
        ? "perShare"
        : concept?.unit === "shares"
          ? "shares"
          : "USD";
    const splitAdjustment = read.splitAdjustment
      ? {
          asOf: read.splitAdjustment.asOf,
          operation: read.splitAdjustment.operation,
          status: read.splitAdjustment.result.status,
          factor: read.splitAdjustment.result.factor,
          reportedValue: read.splitAdjustment.result.reported,
          adjustedValue: read.splitAdjustment.result.adjusted,
          reportedFormatted: formatLineItem(
            read.splitAdjustment.result.reported,
            concept?.unit,
          ),
          adjustedFormatted: formatLineItem(
            read.splitAdjustment.result.adjusted,
            concept?.unit,
          ),
          splits: read.splitAdjustment.result.splits,
        }
      : undefined;

    return fromFact(concept?.label ?? read.lineItem, read.fact ?? undefined, {
      formatted: formatLineItem(read.fact?.value ?? null, concept?.unit),
      unit,
      lineItem: read.lineItem,
      period: readPeriod ?? undefined,
      periodLabel,
      cik: options.cik,
      splitAdjustment,
    });
  });

  const periods = Array.from(
    new Set(inputs.filter((i) => i.value !== null).map((i) => i.period ?? "")),
  ).filter(Boolean);

  return {
    metric: metric.label,
    formula: metric.description,
    value,
    formatted: formatMetric(value, metric.format),
    periods,
    // Year-over-year metrics legitimately span two periods; anything else
    // drawing on more than one is worth surfacing.
    periodMismatch: periods.length > 1 && metric.group !== "Growth",
    inputs,
  };
}
