import type { CompsMetricId, CompsValueState } from "@/lib/comps/types";
import type { CompanyType } from "@/lib/valuation/classification";

export const HISTORICAL_VALUATION_METRIC_IDS = [
  "priceToEarnings",
  "enterpriseValueToRevenue",
  "enterpriseValueToEbitda",
  "enterpriseValueToEbit",
  "priceToFreeCashFlow",
  "freeCashFlowYield",
] as const satisfies readonly CompsMetricId[];

export type HistoricalValuationMetricId = (typeof HISTORICAL_VALUATION_METRIC_IDS)[number];
export type HistoricalValuationPeriod = "1Y" | "3Y" | "5Y" | "max";

export type HistoricalDenominatorId =
  | "revenue"
  | "ebitda"
  | "ebit"
  | "dilutedEps"
  | "freeCashFlow";

export interface HistoricalMetricDefinition {
  id: HistoricalValuationMetricId;
  denominator: HistoricalDenominatorId;
  formula: string;
  sourceKind: "item" | "metric";
  sourceKey: string;
}

export const HISTORICAL_METRIC_DEFINITIONS: readonly HistoricalMetricDefinition[] = [
  { id: "priceToEarnings", denominator: "dilutedEps", formula: "Market price / split-adjusted diluted EPS", sourceKind: "metric", sourceKey: "dilutedEps" },
  { id: "enterpriseValueToRevenue", denominator: "revenue", formula: "Historical enterprise value / latest available fiscal-year revenue", sourceKind: "item", sourceKey: "revenue" },
  { id: "enterpriseValueToEbitda", denominator: "ebitda", formula: "Historical enterprise value / latest available fiscal-year EBITDA", sourceKind: "metric", sourceKey: "ebitda" },
  { id: "enterpriseValueToEbit", denominator: "ebit", formula: "Historical enterprise value / latest available fiscal-year operating income", sourceKind: "item", sourceKey: "operatingIncome" },
  { id: "priceToFreeCashFlow", denominator: "freeCashFlow", formula: "Historical market capitalization / latest available fiscal-year free cash flow", sourceKind: "metric", sourceKey: "freeCashFlow" },
  { id: "freeCashFlowYield", denominator: "freeCashFlow", formula: "Latest available fiscal-year free cash flow / historical market capitalization", sourceKind: "metric", sourceKey: "freeCashFlow" },
] as const;

export const HISTORICAL_METRIC_DEFINITION_BY_ID = new Map(
  HISTORICAL_METRIC_DEFINITIONS.map((definition) => [definition.id, definition]),
);

export interface HistoricalFinancialState {
  periodKey: string;
  periodLabel: string;
  periodEnd: string;
  filingDate: string;
  values: Record<HistoricalDenominatorId | "dilutedShares", number | null>;
  availableOn: Record<HistoricalDenominatorId | "dilutedShares", string | null>;
  dilutedSharesReported: number | null;
  dilutedShareAdjustmentFactor: number;
  dilutedShareAdjustmentStatus: "noAdjustment" | "adjusted" | "unavailable";
}

export interface HistoricalBalanceState {
  availableOn: string;
  periodKey: string;
  periodEnd: string;
  filingDate: string;
  debtPeriodKey: string;
  debtPeriodEnd: string;
  debtFilingDate: string;
  cash: number | null;
  totalDebt: number | null;
  netDebt: number | null;
  minorityInterest: number | null;
  sharesOutstanding: number | null;
  sharesReported: number | null;
  sharesFilingDate: string | null;
  shareAdjustmentFactor: number;
  shareAdjustmentStatus: "noAdjustment" | "adjusted" | "unavailable";
  debtStatus: "reported" | "knownZero" | "missing";
}

export interface HistoricalValuationObservation {
  marketDate: string;
  marketPrice: number;
  marketPriceSource: string;
  financialPeriod: {
    key: string;
    label: string;
    end: string;
    filingDate: string;
  } | null;
  balanceSheet: {
    periodKey: string;
    end: string;
    filingDate: string;
    debtPeriodKey: string;
    debtEnd: string;
    debtFilingDate: string;
    debtStatus: HistoricalBalanceState["debtStatus"];
  } | null;
  shareBasis: {
    kind: "splitAdjustedPeriodEnd" | "splitAdjustedDilutedWeightedAverage" | "unavailable";
    value: number | null;
    reportedValue: number | null;
    periodKey: string | null;
    periodEnd: string | null;
    filingDate: string | null;
    adjustmentFactor: number;
    adjustmentStatus: HistoricalBalanceState["shareAdjustmentStatus"];
  };
  components: {
    marketCap: number | null;
    enterpriseValue: number | null;
    cash: number | null;
    totalDebt: number | null;
    netDebt: number | null;
    minorityInterest: number | null;
    denominators: Record<HistoricalDenominatorId, number | null>;
    denominatorAvailableOn: Record<HistoricalDenominatorId, string | null>;
  };
  multiples: Record<HistoricalValuationMetricId, CompsValueState>;
}

export interface HistoricalValuationStatistics {
  metricId: HistoricalValuationMetricId;
  period: HistoricalValuationPeriod;
  observationCount: number;
  sufficient: boolean;
  current: CompsValueState;
  low: number | null;
  percentile25: number | null;
  median: number | null;
  mean: number | null;
  percentile75: number | null;
  high: number | null;
  currentPercentile: number | null;
  premiumDiscount: number | null;
}

export interface HistoricalValuationData {
  ticker: string;
  companyName: string;
  classification: CompanyType;
  classificationLabel: string;
  priceSource: string;
  sampling: "monthEndPlusLatest";
  availableMetrics: HistoricalValuationMetricId[];
  observations: HistoricalValuationObservation[];
  methodology: {
    denominatorBasis: "latestCompletedFiscalYearAvailableOnMarketDate";
    shareBasis: "splitAdjustedToCurrentProviderBasis";
    balanceSheetBasis: "latestEligibleFiledSnapshotWithDebtCarryForward";
    maximumHistoryYears: number;
  };
}

export type HistoricalSeriesValue =
  | number
  | "missing"
  | "notMeaningful"
  | "notApplicable";

export interface HistoricalValuationSeriesPoint {
  marketDate: string;
  /** Values follow HISTORICAL_VALUATION_METRIC_IDS order. */
  values: HistoricalSeriesValue[];
}

export interface HistoricalValuationViewModel
  extends Omit<HistoricalValuationData, "observations"> {
  series: HistoricalValuationSeriesPoint[];
  latestObservation: HistoricalValuationObservation | null;
}
