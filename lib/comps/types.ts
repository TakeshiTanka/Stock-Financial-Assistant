import type { CompanyType } from "@/lib/valuation/classification";

export const MAX_COMPS_PEERS = 10;
export const COMPS_LOAD_CONCURRENCY = 3;
export const MIN_STAT_OBSERVATIONS = 2;

export type CompsValueState =
  | { status: "valid"; value: number }
  | { status: "missing"; reason: string }
  | { status: "notMeaningful"; reason: string }
  | { status: "notApplicable"; reason: string };

export type CompsMetricGroup =
  | "market"
  | "size"
  | "growth"
  | "profitability"
  | "capitalStructure"
  | "valuation";

export type CompsMetricFormat =
  | "price"
  | "currency"
  | "shares"
  | "percent"
  | "multiple";

export type CompsMetricScope = "universal" | "enterprise" | "industrial";

export type CompsMetricId =
  | "price"
  | "marketCap"
  | "enterpriseValue"
  | "revenue"
  | "ebitda"
  | "ebit"
  | "netIncome"
  | "dilutedEps"
  | "freeCashFlow"
  | "dilutedShares"
  | "revenueGrowth"
  | "ebitdaGrowth"
  | "epsGrowth"
  | "freeCashFlowGrowth"
  | "grossMargin"
  | "ebitdaMargin"
  | "operatingMargin"
  | "freeCashFlowMargin"
  | "roic"
  | "netDebt"
  | "netDebtToEbitda"
  | "enterpriseValueToRevenue"
  | "enterpriseValueToEbitda"
  | "enterpriseValueToEbit"
  | "priceToEarnings"
  | "priceToFreeCashFlow"
  | "freeCashFlowYield";

export interface CompsMetricDefinition {
  id: CompsMetricId;
  label: string;
  shortLabel: string;
  group: CompsMetricGroup;
  format: CompsMetricFormat;
  scope: CompsMetricScope;
  definition: string;
  periodBasis: "market" | "latestFiscalYear" | "latestBalanceSheet" | "mixed";
  canonicalSource: string;
  provenanceKey?: string;
  supportsImpliedValuation?: boolean;
  supportsPremiumDiscount?: boolean;
}

export const COMPS_METRICS: readonly CompsMetricDefinition[] = [
  { id: "price", label: "Price", shortLabel: "Price", group: "market", format: "price", scope: "universal", definition: "Latest observed closing price.", periodBasis: "market", canonicalSource: "CompanyOverview.market.price" },
  { id: "marketCap", label: "Market Capitalization", shortLabel: "Market Cap", group: "market", format: "currency", scope: "universal", definition: "Latest price multiplied by canonical split-aligned shares outstanding.", periodBasis: "mixed", canonicalSource: "CompanyOverview.market.marketCap" },
  { id: "enterpriseValue", label: "Enterprise Value", shortLabel: "EV", group: "market", format: "currency", scope: "enterprise", definition: "Market capitalization plus canonical aggregate debt and minority interest, less cash and investments.", periodBasis: "mixed", canonicalSource: "CompanyOverview.market.enterpriseValue" },
  { id: "revenue", label: "Revenue", shortLabel: "Revenue", group: "size", format: "currency", scope: "universal", definition: "Revenue for the latest completed fiscal year.", periodBasis: "latestFiscalYear", canonicalSource: "CompanyOverview.financial.revenue", provenanceKey: "revenue" },
  { id: "ebitda", label: "EBITDA", shortLabel: "EBITDA", group: "size", format: "currency", scope: "industrial", definition: "Latest fiscal-year operating income plus depreciation and amortization when both inputs are available.", periodBasis: "latestFiscalYear", canonicalSource: "Canonical metric engine: ebitda", provenanceKey: "ebitda" },
  { id: "ebit", label: "EBIT / Operating Income", shortLabel: "EBIT", group: "size", format: "currency", scope: "industrial", definition: "Operating income for the latest completed fiscal year.", periodBasis: "latestFiscalYear", canonicalSource: "CompanyOverview.history.operatingIncome", provenanceKey: "operatingIncome" },
  { id: "netIncome", label: "Net Income", shortLabel: "Net Income", group: "size", format: "currency", scope: "universal", definition: "Net income for the latest completed fiscal year.", periodBasis: "latestFiscalYear", canonicalSource: "CompanyOverview.financial.netIncome", provenanceKey: "netIncome" },
  { id: "dilutedEps", label: "Diluted EPS", shortLabel: "Diluted EPS", group: "size", format: "price", scope: "universal", definition: "Split-adjusted diluted EPS for the latest completed fiscal year.", periodBasis: "latestFiscalYear", canonicalSource: "CompanyOverview.history.dilutedEps", provenanceKey: "epsDiluted" },
  { id: "freeCashFlow", label: "Free Cash Flow", shortLabel: "FCF", group: "size", format: "currency", scope: "industrial", definition: "Latest fiscal-year operating cash flow less canonical capital expenditure.", periodBasis: "latestFiscalYear", canonicalSource: "CompanyOverview.financial.freeCashFlow", provenanceKey: "freeCashFlow" },
  { id: "dilutedShares", label: "Diluted Weighted-Average Shares", shortLabel: "Diluted Shares", group: "size", format: "shares", scope: "universal", definition: "Split-adjusted diluted weighted-average shares for the latest completed fiscal year.", periodBasis: "latestFiscalYear", canonicalSource: "CompanyOverview.financial.dilutedShares", provenanceKey: "sharesDiluted" },
  { id: "revenueGrowth", label: "Revenue Growth", shortLabel: "Revenue Growth", group: "growth", format: "percent", scope: "universal", definition: "Year-over-year growth in latest fiscal-year revenue.", periodBasis: "latestFiscalYear", canonicalSource: "CompanyOverview.growth.revenueYoy", provenanceKey: "revenueGrowth" },
  { id: "ebitdaGrowth", label: "EBITDA Growth", shortLabel: "EBITDA Growth", group: "growth", format: "percent", scope: "industrial", definition: "Year-over-year growth in canonical EBITDA, withheld when the prior denominator is not positive.", periodBasis: "latestFiscalYear", canonicalSource: "Canonical metric engine: ebitdaGrowth", provenanceKey: "ebitdaGrowth" },
  { id: "epsGrowth", label: "Diluted EPS Growth", shortLabel: "EPS Growth", group: "growth", format: "percent", scope: "universal", definition: "Year-over-year growth in split-adjusted diluted EPS, withheld when the prior denominator is not positive.", periodBasis: "latestFiscalYear", canonicalSource: "CompanyOverview.growth.epsYoy", provenanceKey: "epsDiluted" },
  { id: "freeCashFlowGrowth", label: "Free Cash Flow Growth", shortLabel: "FCF Growth", group: "growth", format: "percent", scope: "industrial", definition: "Year-over-year growth in free cash flow, withheld when the prior denominator is not positive.", periodBasis: "latestFiscalYear", canonicalSource: "CompanyOverview.growth.freeCashFlowYoy", provenanceKey: "freeCashFlow" },
  { id: "grossMargin", label: "Gross Margin", shortLabel: "Gross Margin", group: "profitability", format: "percent", scope: "industrial", definition: "Latest fiscal-year gross profit divided by revenue.", periodBasis: "latestFiscalYear", canonicalSource: "CompanyOverview.profitability.grossMargin", provenanceKey: "grossMargin" },
  { id: "ebitdaMargin", label: "EBITDA Margin", shortLabel: "EBITDA Margin", group: "profitability", format: "percent", scope: "industrial", definition: "Latest fiscal-year canonical EBITDA divided by revenue.", periodBasis: "latestFiscalYear", canonicalSource: "CompanyOverview.profitability.ebitdaMargin", provenanceKey: "ebitdaMargin" },
  { id: "operatingMargin", label: "Operating Margin", shortLabel: "Op. Margin", group: "profitability", format: "percent", scope: "industrial", definition: "Latest fiscal-year operating income divided by revenue.", periodBasis: "latestFiscalYear", canonicalSource: "CompanyOverview.profitability.operatingMargin", provenanceKey: "operatingMargin" },
  { id: "freeCashFlowMargin", label: "Free Cash Flow Margin", shortLabel: "FCF Margin", group: "profitability", format: "percent", scope: "industrial", definition: "Latest fiscal-year free cash flow divided by revenue.", periodBasis: "latestFiscalYear", canonicalSource: "CompanyOverview.profitability.freeCashFlowMargin", provenanceKey: "freeCashFlowMargin" },
  { id: "roic", label: "Return on Invested Capital", shortLabel: "ROIC", group: "profitability", format: "percent", scope: "industrial", definition: "Canonical return on invested capital for the latest completed fiscal year.", periodBasis: "latestFiscalYear", canonicalSource: "CompanyOverview.profitability.returnOnInvestedCapital", provenanceKey: "roic" },
  { id: "netDebt", label: "Net Debt / (Net Cash)", shortLabel: "Net Debt", group: "capitalStructure", format: "currency", scope: "enterprise", definition: "Canonical aggregate debt less cash and investments; negative values indicate net cash.", periodBasis: "latestBalanceSheet", canonicalSource: "CompanyOverview.financial.netDebt", provenanceKey: "netDebt" },
  { id: "netDebtToEbitda", label: "Net Debt / EBITDA", shortLabel: "Net Debt/EBITDA", group: "capitalStructure", format: "multiple", scope: "industrial", definition: "Canonical net debt divided by positive latest fiscal-year EBITDA.", periodBasis: "mixed", canonicalSource: "CompanyOverview.capitalStructure.netDebtToEbitda", provenanceKey: "netDebtToEbitda" },
  { id: "enterpriseValueToRevenue", label: "Enterprise Value / Revenue", shortLabel: "EV/Revenue", group: "valuation", format: "multiple", scope: "enterprise", definition: "Current enterprise value divided by latest fiscal-year revenue.", periodBasis: "mixed", canonicalSource: "Central comps multiple function", supportsImpliedValuation: true, supportsPremiumDiscount: true },
  { id: "enterpriseValueToEbitda", label: "Enterprise Value / EBITDA", shortLabel: "EV/EBITDA", group: "valuation", format: "multiple", scope: "industrial", definition: "Current enterprise value divided by positive latest fiscal-year EBITDA.", periodBasis: "mixed", canonicalSource: "Central comps multiple function", supportsImpliedValuation: true, supportsPremiumDiscount: true },
  { id: "enterpriseValueToEbit", label: "Enterprise Value / EBIT", shortLabel: "EV/EBIT", group: "valuation", format: "multiple", scope: "industrial", definition: "Current enterprise value divided by positive latest fiscal-year operating income.", periodBasis: "mixed", canonicalSource: "Central comps multiple function", supportsImpliedValuation: true, supportsPremiumDiscount: true },
  { id: "priceToEarnings", label: "Price / Earnings", shortLabel: "P/E", group: "valuation", format: "multiple", scope: "universal", definition: "Current share price divided by positive split-adjusted latest fiscal-year diluted EPS.", periodBasis: "mixed", canonicalSource: "Central comps multiple function", supportsImpliedValuation: true, supportsPremiumDiscount: true },
  { id: "priceToFreeCashFlow", label: "Price / Free Cash Flow", shortLabel: "P/FCF", group: "valuation", format: "multiple", scope: "industrial", definition: "Current market capitalization divided by positive latest fiscal-year free cash flow.", periodBasis: "mixed", canonicalSource: "Central comps multiple function", supportsImpliedValuation: true, supportsPremiumDiscount: true },
  { id: "freeCashFlowYield", label: "Free Cash Flow Yield", shortLabel: "FCF Yield", group: "valuation", format: "percent", scope: "industrial", definition: "Latest fiscal-year free cash flow divided by current market capitalization. Negative yield remains a valid signed observation.", periodBasis: "mixed", canonicalSource: "Central comps multiple function" },
] as const;

export const COMPS_METRIC_BY_ID = new Map(COMPS_METRICS.map((metric) => [metric.id, metric]));

export const DEFAULT_COMPS_METRICS: readonly CompsMetricId[] = [
  "price", "marketCap", "enterpriseValue", "revenue", "revenueGrowth",
  "ebitda", "ebitdaMargin", "freeCashFlow", "roic", "netDebt",
  "enterpriseValueToRevenue", "enterpriseValueToEbitda", "priceToEarnings",
  "priceToFreeCashFlow", "freeCashFlowYield",
];

export const IMPLIED_VALUATION_METRICS = COMPS_METRICS.filter(
  (metric) => metric.supportsImpliedValuation,
).map((metric) => metric.id);

export interface ComparableCompanyInput {
  ticker: string;
  companyName: string;
  classification: CompanyType;
  classificationLabel: string;
  fiscalPeriod: string | null;
  fiscalPeriodEnd: string | null;
  marketPriceAsOf: string | null;
  marketPriceSource: string | null;
  balanceSheetAsOf: string | null;
  minorityInterest: number | null;
  values: Partial<Record<CompsMetricId, number | null>>;
}

export interface ComparableCompany extends Omit<ComparableCompanyInput, "values"> {
  values: Record<CompsMetricId, CompsValueState>;
  warnings: string[];
}

export interface PeerStatistics {
  metricId: CompsMetricId;
  observationCount: number;
  quality: "unavailable" | "weak" | "adequate" | "strong";
  low: number | null;
  percentile25: number | null;
  median: number | null;
  mean: number | null;
  percentile75: number | null;
  high: number | null;
}

export type ImpliedValuationMetric = Extract<CompsMetricId,
  | "enterpriseValueToRevenue"
  | "enterpriseValueToEbitda"
  | "enterpriseValueToEbit"
  | "priceToEarnings"
  | "priceToFreeCashFlow"
>;

export type ImpliedMultipleSource =
  | { type: "statistic"; statistic: "low" | "median" | "mean" | "high" }
  | { type: "peer"; ticker: string };

export interface ImpliedValuationResult {
  status: Exclude<CompsValueState["status"], "valid"> | "valid";
  reason: string | null;
  metricId: ImpliedValuationMetric;
  sourceLabel: string;
  selectedMultiple: number | null;
  targetDenominator: number | null;
  impliedEnterpriseValue: number | null;
  impliedEquityValue: number | null;
  dilutedShares: number | null;
  impliedSharePrice: number | null;
  currentPrice: number | null;
  upsideDownside: number | null;
}

export interface PeerLoadFailure {
  ticker: string;
  reason: string;
}

export interface PeerLoadResponse {
  peers: ComparableCompany[];
  failures: PeerLoadFailure[];
  requested: number;
  concurrency: number;
}
