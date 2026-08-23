export const TEAR_SHEET_CONFIG_VERSION = 1 as const;

export const TEAR_SHEET_SECTIONS = [
  { id: "companyProfile", label: "Company Profile" },
  { id: "financialSummary", label: "Financial Summary" },
  { id: "keyMetrics", label: "Key Metrics" },
  { id: "historicalCharts", label: "Historical Charts" },
  { id: "capitalAllocation", label: "Capital Allocation" },
  { id: "dcfValuation", label: "DCF Valuation" },
  { id: "shareCount", label: "Share Count" },
  { id: "researchSignals", label: "Research Signals" },
] as const;

export type TearSheetSectionId = (typeof TEAR_SHEET_SECTIONS)[number]["id"];

export const FINANCIAL_METRIC_OPTIONS = [
  { id: "revenue", label: "Revenue" },
  { id: "revenueGrowth", label: "Revenue Growth" },
  { id: "operatingIncome", label: "Operating Income" },
  { id: "operatingMargin", label: "Operating Margin" },
  { id: "netIncome", label: "Net Income" },
  { id: "dilutedEps", label: "Diluted EPS" },
  { id: "operatingCashFlow", label: "Operating Cash Flow" },
  { id: "freeCashFlow", label: "Free Cash Flow" },
  { id: "freeCashFlowMargin", label: "FCF Margin" },
] as const;

export type FinancialMetricId = (typeof FINANCIAL_METRIC_OPTIONS)[number]["id"];

export const GROWTH_METRIC_OPTIONS = [
  { id: "revenueYoy", label: "Revenue YoY" },
  { id: "revenue3yCagr", label: "Revenue 3Y CAGR" },
  { id: "revenue5yCagr", label: "Revenue 5Y CAGR" },
  { id: "epsYoy", label: "EPS YoY" },
  { id: "freeCashFlowYoy", label: "FCF YoY" },
  { id: "dilutedSharesYoy", label: "Diluted Shares YoY" },
] as const;

export type GrowthMetricId = (typeof GROWTH_METRIC_OPTIONS)[number]["id"];

export const PROFITABILITY_METRIC_OPTIONS = [
  { id: "grossMargin", label: "Gross Margin" },
  { id: "operatingMargin", label: "Operating Margin" },
  { id: "ebitdaMargin", label: "EBITDA Margin" },
  { id: "netMargin", label: "Net Margin" },
  { id: "freeCashFlowMargin", label: "FCF Margin" },
  { id: "returnOnAssets", label: "ROA" },
  { id: "returnOnEquity", label: "ROE" },
  { id: "returnOnInvestedCapital", label: "ROIC" },
] as const;

export type ProfitabilityMetricId = (typeof PROFITABILITY_METRIC_OPTIONS)[number]["id"];

export const CAPITAL_STRUCTURE_METRIC_OPTIONS = [
  { id: "cashAndInvestments", label: "Cash & Investments" },
  { id: "debt", label: "Debt" },
  { id: "netDebt", label: "Net Debt / (Cash)" },
  { id: "netDebtToEbitda", label: "Net Debt / EBITDA" },
  { id: "debtToEquity", label: "Debt / Equity" },
] as const;

export type CapitalStructureMetricId = (typeof CAPITAL_STRUCTURE_METRIC_OPTIONS)[number]["id"];

export const VALUATION_METRIC_OPTIONS = [
  { id: "priceToEarnings", label: "P / E" },
  { id: "enterpriseValueToRevenue", label: "EV / Revenue" },
  { id: "enterpriseValueToEbitda", label: "EV / EBITDA" },
  { id: "priceToFreeCashFlow", label: "P / FCF" },
  { id: "freeCashFlowYield", label: "FCF Yield" },
  { id: "dcfBear", label: "DCF Bear" },
  { id: "dcfBase", label: "DCF Base" },
  { id: "dcfBull", label: "DCF Bull" },
] as const;

export type ValuationMetricId = (typeof VALUATION_METRIC_OPTIONS)[number]["id"];

export const TEAR_SHEET_CHART_OPTIONS = [
  { id: "financialPerformance", label: "Revenue + Earnings + FCF" },
  { id: "revenue", label: "Revenue" },
  { id: "revenueNetIncome", label: "Revenue + Net Income" },
  { id: "revenueFcf", label: "Revenue + FCF" },
  { id: "margins", label: "Margins" },
  { id: "freeCashFlow", label: "Free Cash Flow" },
  { id: "shareCount", label: "Share Count" },
  { id: "capitalAllocation", label: "Capital Allocation" },
  { id: "buybacksShares", label: "Buybacks vs Shares" },
] as const;

export type TearSheetChartId = (typeof TEAR_SHEET_CHART_OPTIONS)[number]["id"];
export type TearSheetHistoricalPeriod = 3 | 5 | 10;
export type TearSheetShareBasis = "splitAdjusted" | "asReported";
export type TearSheetValuationScenario = "bear" | "base" | "bull" | "all";
export type TearSheetDensity = "compact" | "standard";
export type TearSheetSourceDetail = "compact" | "detailed";

export interface TearSheetConfig {
  version: typeof TEAR_SHEET_CONFIG_VERSION;
  sections: Array<{ id: TearSheetSectionId; enabled: boolean }>;
  marketSnapshot: boolean;
  metricGroups: {
    growth: boolean;
    profitability: boolean;
    capitalStructure: boolean;
    valuation: boolean;
  };
  selectedMetrics: {
    financialSummary: FinancialMetricId[];
    growth: GrowthMetricId[];
    profitability: ProfitabilityMetricId[];
    capitalStructure: CapitalStructureMetricId[];
    valuation: ValuationMetricId[];
  };
  selectedCharts: TearSheetChartId[];
  historicalPeriod: TearSheetHistoricalPeriod;
  shareBasis: TearSheetShareBasis;
  valuationScenario: TearSheetValuationScenario;
  density: TearSheetDensity;
  sourceDetail: TearSheetSourceDetail;
}

const DEFAULT_CONFIG: TearSheetConfig = {
  version: TEAR_SHEET_CONFIG_VERSION,
  sections: TEAR_SHEET_SECTIONS.map(({ id }) => ({ id, enabled: true })),
  marketSnapshot: true,
  metricGroups: {
    growth: true,
    profitability: true,
    capitalStructure: true,
    valuation: true,
  },
  selectedMetrics: {
    financialSummary: FINANCIAL_METRIC_OPTIONS.map(({ id }) => id),
    growth: ["revenueYoy", "revenue3yCagr", "revenue5yCagr"],
    profitability: [
      "grossMargin",
      "operatingMargin",
      "netMargin",
      "freeCashFlowMargin",
      "returnOnInvestedCapital",
    ],
    capitalStructure: ["cashAndInvestments", "debt", "netDebt", "netDebtToEbitda"],
    valuation: [
      "priceToEarnings",
      "enterpriseValueToRevenue",
      "enterpriseValueToEbitda",
      "priceToFreeCashFlow",
      "freeCashFlowYield",
    ],
  },
  selectedCharts: ["financialPerformance", "margins"],
  historicalPeriod: 5,
  shareBasis: "splitAdjusted",
  valuationScenario: "all",
  density: "compact",
  sourceDetail: "detailed",
};

export function defaultTearSheetConfig(): TearSheetConfig {
  return structuredClone(DEFAULT_CONFIG);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function enumValue<T extends string | number>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function selectedIds<T extends string>(
  value: unknown,
  allowed: ReadonlyArray<{ id: T }>,
  fallback: T[],
  limit = Number.POSITIVE_INFINITY,
): T[] {
  if (!Array.isArray(value)) return [...fallback];
  const valid = new Set(allowed.map(({ id }) => id));
  return [...new Set(value.filter((id): id is T => typeof id === "string" && valid.has(id as T)))].slice(0, limit);
}

/**
 * Migrate and sanitize a saved configuration at the persistence boundary.
 * Unknown fields and IDs are ignored; missing fields inherit the current
 * defaults. Future versions fall back completely rather than being guessed at.
 */
export function migrateTearSheetConfig(value: unknown): TearSheetConfig {
  const fallback = defaultTearSheetConfig();
  if (!isRecord(value)) return fallback;
  const version = value.version;
  if (typeof version === "number" && version > TEAR_SHEET_CONFIG_VERSION) return fallback;

  const rawSections = Array.isArray(value.sections) ? value.sections : [];
  const validSections = new Set<TearSheetSectionId>(TEAR_SHEET_SECTIONS.map(({ id }) => id));
  const sections: TearSheetConfig["sections"] = [];
  for (const item of rawSections) {
    if (!isRecord(item) || !validSections.has(item.id as TearSheetSectionId)) continue;
    const id = item.id as TearSheetSectionId;
    if (sections.some((section) => section.id === id)) continue;
    sections.push({ id, enabled: typeof item.enabled === "boolean" ? item.enabled : true });
  }
  for (const section of fallback.sections) {
    if (!sections.some(({ id }) => id === section.id)) sections.push(section);
  }

  const groups = isRecord(value.metricGroups) ? value.metricGroups : {};
  const metrics = isRecord(value.selectedMetrics) ? value.selectedMetrics : {};

  return {
    version: TEAR_SHEET_CONFIG_VERSION,
    sections,
    marketSnapshot: typeof value.marketSnapshot === "boolean" ? value.marketSnapshot : fallback.marketSnapshot,
    metricGroups: {
      growth: typeof groups.growth === "boolean" ? groups.growth : fallback.metricGroups.growth,
      profitability: typeof groups.profitability === "boolean" ? groups.profitability : fallback.metricGroups.profitability,
      capitalStructure: typeof groups.capitalStructure === "boolean" ? groups.capitalStructure : fallback.metricGroups.capitalStructure,
      valuation: typeof groups.valuation === "boolean" ? groups.valuation : fallback.metricGroups.valuation,
    },
    selectedMetrics: {
      financialSummary: selectedIds(metrics.financialSummary, FINANCIAL_METRIC_OPTIONS, fallback.selectedMetrics.financialSummary),
      growth: selectedIds(metrics.growth, GROWTH_METRIC_OPTIONS, fallback.selectedMetrics.growth),
      profitability: selectedIds(metrics.profitability, PROFITABILITY_METRIC_OPTIONS, fallback.selectedMetrics.profitability),
      capitalStructure: selectedIds(metrics.capitalStructure, CAPITAL_STRUCTURE_METRIC_OPTIONS, fallback.selectedMetrics.capitalStructure),
      valuation: selectedIds(metrics.valuation, VALUATION_METRIC_OPTIONS, fallback.selectedMetrics.valuation),
    },
    selectedCharts: selectedIds(value.selectedCharts ?? value.charts, TEAR_SHEET_CHART_OPTIONS, fallback.selectedCharts, 4),
    historicalPeriod: enumValue(value.historicalPeriod ?? value.period, [3, 5, 10] as const, fallback.historicalPeriod),
    shareBasis: enumValue(value.shareBasis ?? value.basis, ["splitAdjusted", "asReported"] as const, fallback.shareBasis),
    valuationScenario: enumValue(value.valuationScenario ?? value.scenario, ["bear", "base", "bull", "all"] as const, fallback.valuationScenario),
    density: enumValue(value.density, ["compact", "standard"] as const, fallback.density),
    sourceDetail: enumValue(value.sourceDetail, ["compact", "detailed"] as const, fallback.sourceDetail),
  };
}

export function moveTearSheetSection(
  config: TearSheetConfig,
  id: TearSheetSectionId,
  direction: -1 | 1,
): TearSheetConfig {
  const index = config.sections.findIndex((section) => section.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= config.sections.length) return config;
  const sections = [...config.sections];
  [sections[index], sections[target]] = [sections[target], sections[index]];
  return { ...config, sections };
}

