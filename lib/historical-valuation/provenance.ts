import type { CompanyData } from "@/lib/company-data";
import { COMPS_METRIC_BY_ID } from "@/lib/comps/types";
import { adjustShareCount } from "@/lib/corporate-actions";
import { formatCompact, formatLineItem, formatMetric } from "@/lib/format";
import {
  HISTORICAL_METRIC_DEFINITION_BY_ID,
  type HistoricalValuationMetricId,
  type HistoricalValuationObservation,
} from "@/lib/historical-valuation/types";
import { buildMetricLineage } from "@/lib/lineage";
import { METRIC_BY_KEY, shareBasisOf } from "@/lib/metrics";
import {
  fromFact,
  fromValue,
  type CalculationLineage,
  type ProvenanceEntry,
  type SplitAdjustmentProvenance,
} from "@/lib/provenance";
import { CONCEPT_BY_KEY } from "@/lib/sec/concepts";
import type { LineItemKey, Period } from "@/lib/types";

function resolvePeriod(data: CompanyData, key: string): {
  period: Period;
  quarterly: boolean;
  index: number;
} | null {
  const quarterly = key.startsWith("Q:");
  const bare = quarterly ? key.slice(2) : key;
  const periods = quarterly ? data.financials.quarterly : data.financials.annual;
  const index = periods.findIndex((period) => period.key === bare);
  return index >= 0 ? { period: periods[index], quarterly, index } : null;
}

function factEntry(
  data: CompanyData,
  lineItem: LineItemKey,
  periodKey: string,
): ProvenanceEntry {
  const resolved = resolvePeriod(data, periodKey);
  const concept = CONCEPT_BY_KEY.get(lineItem);
  const fact = data.financials.facts[lineItem]?.[periodKey];
  return fromFact(concept?.label ?? lineItem, fact, {
    formatted: formatLineItem(fact?.value ?? null, concept?.unit),
    unit: concept?.unit === "shares" ? "shares" : concept?.unit === "USD/shares" ? "perShare" : "USD",
    lineItem,
    period: resolved?.period,
    periodLabel: resolved?.period.fiscalPeriod === "FY"
      ? `FY${resolved.period.fiscalYear}`
      : resolved?.period.key,
    cik: data.financials.profile.cik,
  });
}

function shareEntry(
  data: CompanyData,
  observation: HistoricalValuationObservation,
): ProvenanceEntry | null {
  const periodKey = observation.shareBasis.periodKey;
  const periodEnd = observation.shareBasis.periodEnd;
  if (!periodKey || !periodEnd) return null;
  const lineItem: LineItemKey = observation.shareBasis.kind === "splitAdjustedPeriodEnd"
    ? "sharesOutstanding"
    : "sharesDiluted";
  const resolved = resolvePeriod(data, periodKey);
  const fact = data.financials.facts[lineItem]?.[periodKey];
  const adjusted = adjustShareCount(fact?.value ?? null, data.prices?.splits ?? null, periodEnd);
  const splitAdjustment: SplitAdjustmentProvenance = {
    asOf: periodEnd,
    operation: "multiply",
    status: adjusted.status,
    factor: adjusted.factor,
    reportedValue: adjusted.reported,
    adjustedValue: adjusted.adjusted,
    reportedFormatted: formatCompact(adjusted.reported, 1),
    adjustedFormatted: formatCompact(adjusted.adjusted, 1),
    splits: adjusted.splits,
  };
  return fromFact(
    observation.shareBasis.kind === "splitAdjustedPeriodEnd"
      ? "Period-end shares"
      : "Diluted weighted-average shares",
    fact,
    {
      formatted: formatCompact(adjusted.adjusted, 1),
      unit: "shares",
      lineItem,
      period: resolved?.period,
      periodLabel: resolved?.period.fiscalPeriod === "FY"
        ? `FY${resolved.period.fiscalYear}`
        : resolved?.period.key,
      cik: data.financials.profile.cik,
      splitAdjustment,
    },
  );
}

function denominatorEntries(
  data: CompanyData,
  observation: HistoricalValuationObservation,
  metricId: HistoricalValuationMetricId,
): ProvenanceEntry[] {
  const definition = HISTORICAL_METRIC_DEFINITION_BY_ID.get(metricId)!;
  const periodKey = observation.financialPeriod?.key;
  if (!periodKey) return [];
  if (definition.sourceKind === "item") {
    return [factEntry(data, definition.sourceKey as LineItemKey, periodKey)];
  }
  const metric = METRIC_BY_KEY.get(definition.sourceKey);
  const resolved = resolvePeriod(data, periodKey);
  if (!metric || !resolved) return [];
  const periods = resolved.quarterly ? data.financials.quarterly : data.financials.annual;
  const lineage = buildMetricLineage(
    metric,
    data.financials.facts,
    resolved.period,
    resolved.index > 0 ? periods[resolved.index - 1] : null,
    shareBasisOf(data.financials, data.prices?.splits ?? null),
    { quarterly: resolved.quarterly, cik: data.financials.profile.cik },
  );
  return [
    fromValue(metric.label, lineage.value, "calculated", {
      formatted: lineage.formatted,
      derivation: lineage.formula,
      asOf: resolved.period.end,
      period: resolved.period.fiscalPeriod === "FY" ? `FY${resolved.period.fiscalYear}` : resolved.period.key,
      unit: metric.format === "perShare" ? "perShare" : "USD",
    }),
    ...lineage.inputs,
  ];
}

function balanceEntries(
  data: CompanyData,
  observation: HistoricalValuationObservation,
): ProvenanceEntry[] {
  const balance = observation.balanceSheet;
  if (!balance) return [];
  const entries = [
    factEntry(data, "cashAndEquivalents", balance.periodKey),
    factEntry(data, "shortTermInvestments", balance.periodKey),
    factEntry(data, "totalDebt", balance.debtPeriodKey),
    factEntry(data, "shortTermDebt", balance.debtPeriodKey),
    factEntry(data, "longTermDebt", balance.debtPeriodKey),
  ];
  if (observation.components.minorityInterest !== null) {
    entries.push(factEntry(data, "minorityInterest", balance.periodKey));
  }
  entries.push(
    fromValue("Canonical net debt", observation.components.netDebt, "calculated", {
      formatted: formatCompact(observation.components.netDebt, 1),
      derivation: "Canonical aggregate debt less cash and short-term investments",
      asOf: balance.end,
    }),
    fromValue("Historical enterprise value", observation.components.enterpriseValue, "calculated", {
      formatted: formatCompact(observation.components.enterpriseValue, 1),
      derivation: "Historical market capitalization + canonical net debt + noncontrolling interest",
      asOf: observation.marketDate,
    }),
  );
  return entries;
}

export function buildHistoricalValuationLineage(
  data: CompanyData,
  observation: HistoricalValuationObservation,
  metricId: HistoricalValuationMetricId,
): CalculationLineage {
  const definition = HISTORICAL_METRIC_DEFINITION_BY_ID.get(metricId)!;
  const metric = COMPS_METRIC_BY_ID.get(metricId)!;
  const state = observation.multiples[metricId];
  const value = state.status === "valid" ? state.value : null;
  const inputs: ProvenanceEntry[] = [
    fromValue("Historical market price", observation.marketPrice, "marketData", {
      formatted: `$${observation.marketPrice.toFixed(2)}`,
      asOf: observation.marketDate,
    }),
  ];
  const usesMarketCap = metricId === "priceToFreeCashFlow" || metricId === "freeCashFlowYield";
  const usesEnterpriseValue = metricId.startsWith("enterpriseValue");
  if (usesMarketCap || usesEnterpriseValue) {
    const shares = shareEntry(data, observation);
    if (shares) inputs.push(shares);
    inputs.push(fromValue("Historical market capitalization", observation.components.marketCap, "calculated", {
      formatted: formatCompact(observation.components.marketCap, 1),
      derivation: "Historical split-adjusted price multiplied by split-aligned historical share count",
      asOf: observation.marketDate,
    }));
  }
  if (usesEnterpriseValue) inputs.push(...balanceEntries(data, observation));
  inputs.push(...denominatorEntries(data, observation, metricId));
  const periods = [...new Set(inputs.flatMap((input) => input.period ? [input.period] : []))];

  return {
    metric: metric.label,
    formula: definition.formula,
    formatted: state.status === "notMeaningful"
      ? "NM"
      : state.status === "notApplicable"
        ? "N/A"
        : formatMetric(value, metric.format === "percent" ? "percent" : "multiple"),
    value,
    periods,
    periodMismatch: periods.length > 1,
    inputs,
  };
}
