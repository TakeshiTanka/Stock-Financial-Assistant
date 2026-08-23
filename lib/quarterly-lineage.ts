import { formatLineItem, formatMetric } from "@/lib/format";
import {
  buildQuarterlyCompanyFinancials,
  priorYearQuarter,
  previousFiscalQuarter,
  QUARTERLY_METRIC_FORMULAS,
  quarterlyMetricLabel,
  type QuarterlyMetricId,
} from "@/lib/quarterly";
import { fromFact, type CalculationLineage, type ProvenanceEntry } from "@/lib/provenance";
import { CONCEPT_BY_KEY } from "@/lib/sec/concepts";
import type { SplitEvent } from "@/lib/corporate-actions";
import type { Financials, LineItemKey, Period } from "@/lib/types";

const INPUTS: Record<
  QuarterlyMetricId,
  Array<{ key: LineItemKey; comparison?: "priorYear" | "priorQuarter" }>
> = {
  revenueYoy: [
    { key: "revenue" },
    { key: "revenue", comparison: "priorYear" },
  ],
  revenueQoq: [
    { key: "revenue" },
    { key: "revenue", comparison: "priorQuarter" },
  ],
  netIncomeYoy: [
    { key: "netIncome" },
    { key: "netIncome", comparison: "priorYear" },
  ],
  dilutedEpsYoy: [
    { key: "epsDiluted" },
    { key: "epsDiluted", comparison: "priorYear" },
  ],
  freeCashFlowYoy: [
    { key: "operatingCashFlow" },
    { key: "capex" },
    { key: "operatingCashFlow", comparison: "priorYear" },
    { key: "capex", comparison: "priorYear" },
  ],
  grossMargin: [{ key: "grossProfit" }, { key: "revenue" }],
  operatingMargin: [{ key: "operatingIncome" }, { key: "revenue" }],
  netMargin: [{ key: "netIncome" }, { key: "revenue" }],
  freeCashFlow: [{ key: "operatingCashFlow" }, { key: "capex" }],
  fcfMargin: [{ key: "operatingCashFlow" }, { key: "capex" }, { key: "revenue" }],
  dilutedEpsAdjusted: [{ key: "epsDiluted" }],
  cashAndInvestments: [{ key: "cashAndEquivalents" }, { key: "shortTermInvestments" }],
  totalDebt: [
    { key: "totalDebt" },
    { key: "shortTermDebt" },
    { key: "longTermDebt" },
    { key: "totalAssets" },
    { key: "totalLiabilities" },
  ],
  netDebt: [
    { key: "totalDebt" },
    { key: "shortTermDebt" },
    { key: "longTermDebt" },
    { key: "cashAndEquivalents" },
    { key: "shortTermInvestments" },
    { key: "totalAssets" },
    { key: "totalLiabilities" },
  ],
};

function comparisonPeriod(
  financials: Financials,
  period: Period,
  comparison: "priorYear" | "priorQuarter" | undefined,
): Period | null {
  if (!comparison) return period;
  const key = comparison === "priorYear" ? priorYearQuarter(period) : previousFiscalQuarter(period);
  return financials.quarterly.find((candidate) => candidate.key === key) ?? null;
}

function inputEntry(
  financials: Financials,
  lineItem: LineItemKey,
  period: Period | null,
  cik: string | undefined,
): ProvenanceEntry {
  const concept = CONCEPT_BY_KEY.get(lineItem);
  const fact = period ? financials.facts[lineItem]?.[`Q:${period.key}`] : undefined;
  return fromFact(concept?.label ?? lineItem, fact, {
    formatted: formatLineItem(fact?.value ?? null, concept?.unit),
    unit:
      concept?.unit === "USD/shares"
        ? "perShare"
        : concept?.unit === "shares"
          ? "shares"
          : "USD",
    lineItem,
    period: period ?? undefined,
    periodLabel: period?.key ?? "Comparison quarter unavailable",
    cik,
  });
}

/** Trace one calculated quarterly value back to its reported quarter inputs. */
export function buildQuarterlyMetricLineage(
  financials: Financials,
  splits: SplitEvent[] | null,
  metricId: QuarterlyMetricId,
  period: Period,
  options: { cik?: string } = {},
): CalculationLineage {
  const model = buildQuarterlyCompanyFinancials(financials, splits, {
    limit: financials.quarterly.length,
  });
  const index = model.quarters.findIndex((quarter) => quarter.key === period.key);
  const point = index < 0 ? undefined : model.series[metricId].values[index];
  const inputs = INPUTS[metricId].map(({ key, comparison }) =>
    inputEntry(financials, key, comparisonPeriod(financials, period, comparison), options.cik),
  );

  if (metricId === "dilutedEpsAdjusted" && point?.splitAdjustment && inputs[0]) {
    const result = point.splitAdjustment;
    inputs[0].splitAdjustment = {
      asOf: period.end,
      operation: "divide",
      status: result.status,
      factor: result.factor,
      reportedValue: result.reported,
      adjustedValue: result.adjusted,
      reportedFormatted: formatLineItem(result.reported, "USD/shares"),
      adjustedFormatted: formatLineItem(result.adjusted, "USD/shares"),
      splits: result.splits,
    };
  }

  const periods = Array.from(
    new Set(inputs.filter((input) => input.value !== null).map((input) => input.period ?? "")),
  ).filter(Boolean);
  const format = model.series[metricId].format;
  const value = point?.value ?? null;
  return {
    metric: quarterlyMetricLabel(metricId),
    formula: QUARTERLY_METRIC_FORMULAS[metricId],
    value,
    formatted: formatMetric(
      value,
      format === "currency" ? "currency" : format === "perShare" ? "perShare" : "percent",
    ),
    periods,
    periodMismatch: false,
    inputs,
  };
}
