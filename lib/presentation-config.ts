import {
  FINANCIAL_METRIC_OPTIONS,
  PROFITABILITY_METRIC_OPTIONS,
  TEAR_SHEET_CHART_OPTIONS,
  VALUATION_METRIC_OPTIONS,
  type FinancialMetricId,
  type ProfitabilityMetricId,
  type TearSheetChartId,
  type TearSheetHistoricalPeriod,
  type TearSheetShareBasis,
  type TearSheetSourceDetail,
  type TearSheetValuationScenario,
  type ValuationMetricId,
} from "@/lib/tear-sheet-config";
import type { CompsMetricId } from "@/lib/comps/types";
import type {
  HistoricalValuationMetricId,
  HistoricalValuationPeriod,
} from "@/lib/historical-valuation/types";
import type { TerminalMethod } from "@/lib/valuation/terminal";
import type { ScenarioId } from "@/lib/valuation/types";

export const PRESENTATION_CONFIG_VERSION = 2 as const;

export const PRESENTATION_SLIDE_TYPES = [
  { id: "title", label: "Title" },
  { id: "companyOverview", label: "Company Overview" },
  { id: "financialPerformance", label: "Financial Performance" },
  { id: "profitability", label: "Profitability & Margins" },
  { id: "freeCashFlow", label: "Free Cash Flow" },
  { id: "capitalAllocation", label: "Capital Allocation" },
  { id: "shareCount", label: "Share Count" },
  { id: "valuationSummary", label: "Valuation Summary" },
  { id: "comparableCompanies", label: "Comparable Companies" },
  { id: "historicalValuation", label: "Historical Valuation" },
  { id: "valuation", label: "Valuation" },
  { id: "dcfSensitivity", label: "DCF Sensitivity" },
] as const;

export type PresentationSlideType = (typeof PRESENTATION_SLIDE_TYPES)[number]["id"];
export type PresentationHistoricalPeriod = TearSheetHistoricalPeriod;
export type PresentationShareBasis = TearSheetShareBasis;
export type PresentationValuationScenario = TearSheetValuationScenario;
export type PresentationSourceDetail = TearSheetSourceDetail;
export type SlidePeriod = "inherit" | PresentationHistoricalPeriod;
export type SlideShareBasis = "inherit" | PresentationShareBasis;
export type SlideValuationScenario = "inherit" | PresentationValuationScenario;

export const OVERVIEW_METRIC_OPTIONS = [
  { id: "price", label: "Price" },
  { id: "marketCap", label: "Market Cap" },
  { id: "enterpriseValue", label: "Enterprise Value" },
  { id: "revenue", label: "Revenue" },
  { id: "revenueGrowth", label: "Revenue Growth" },
  { id: "operatingMargin", label: "Operating Margin" },
  { id: "freeCashFlow", label: "Free Cash Flow" },
  { id: "returnOnInvestedCapital", label: "ROIC" },
] as const;
export type OverviewMetricId = (typeof OVERVIEW_METRIC_OPTIONS)[number]["id"];

export const FCF_METRIC_OPTIONS = [
  { id: "operatingCashFlow", label: "Operating Cash Flow" },
  { id: "capex", label: "Capital Expenditures" },
  { id: "freeCashFlow", label: "Free Cash Flow" },
  { id: "freeCashFlowMargin", label: "FCF Margin" },
] as const;
export type FcfMetricId = (typeof FCF_METRIC_OPTIONS)[number]["id"];

export const CAPITAL_ALLOCATION_METRIC_OPTIONS = [
  { id: "capex", label: "Capital Expenditures" },
  { id: "buybacks", label: "Share Repurchases" },
  { id: "dividends", label: "Dividends Paid" },
  { id: "acquisitions", label: "Acquisitions" },
  { id: "debtIssued", label: "Debt Issued" },
  { id: "debtRepaid", label: "Debt Repaid" },
  { id: "capexToRevenue", label: "CapEx / Revenue" },
  { id: "buybackYield", label: "Buyback Yield" },
  { id: "capitalReturnYield", label: "Capital Return Yield" },
] as const;
export type CapitalAllocationMetricId = (typeof CAPITAL_ALLOCATION_METRIC_OPTIONS)[number]["id"];

export const SHARE_COUNT_METRIC_OPTIONS = [
  { id: "dilutedShares", label: "Diluted Weighted Average" },
  { id: "change1y", label: "1Y Change" },
  { id: "change3y", label: "3Y Change" },
  { id: "change5y", label: "5Y Change" },
  { id: "buybacks", label: "Share Repurchases" },
] as const;
export type ShareCountMetricId = (typeof SHARE_COUNT_METRIC_OPTIONS)[number]["id"];

export const PRESENTATION_VALUATION_METRIC_OPTIONS = VALUATION_METRIC_OPTIONS.filter(
  ({ id }) => !id.startsWith("dcf"),
) as ReadonlyArray<{ id: ValuationMetricId; label: string }>;

export const PRESENTATION_CHART_OPTIONS = TEAR_SHEET_CHART_OPTIONS;

export const PRESENTATION_COMPS_METRIC_OPTIONS = [
  { id: "marketCap", label: "Market Cap" },
  { id: "enterpriseValue", label: "Enterprise Value" },
  { id: "revenue", label: "Revenue" },
  { id: "revenueGrowth", label: "Revenue Growth" },
  { id: "ebitda", label: "EBITDA" },
  { id: "ebitdaMargin", label: "EBITDA Margin" },
  { id: "operatingMargin", label: "Operating Margin" },
  { id: "freeCashFlow", label: "Free Cash Flow" },
  { id: "roic", label: "ROIC" },
  { id: "netDebt", label: "Net Debt / (Cash)" },
  { id: "enterpriseValueToRevenue", label: "EV / Revenue" },
  { id: "enterpriseValueToEbitda", label: "EV / EBITDA" },
  { id: "enterpriseValueToEbit", label: "EV / EBIT" },
  { id: "priceToEarnings", label: "P / E" },
  { id: "priceToFreeCashFlow", label: "P / FCF" },
] as const satisfies ReadonlyArray<{ id: CompsMetricId; label: string }>;
export type PresentationCompsMetricId = (typeof PRESENTATION_COMPS_METRIC_OPTIONS)[number]["id"];

export const PRESENTATION_HISTORICAL_VALUATION_OPTIONS = [
  { id: "priceToEarnings", label: "P / E" },
  { id: "enterpriseValueToRevenue", label: "EV / Revenue" },
  { id: "enterpriseValueToEbitda", label: "EV / EBITDA" },
  { id: "enterpriseValueToEbit", label: "EV / EBIT" },
  { id: "priceToFreeCashFlow", label: "P / FCF" },
  { id: "freeCashFlowYield", label: "FCF Yield" },
] as const satisfies ReadonlyArray<{ id: HistoricalValuationMetricId; label: string }>;

export const PRESENTATION_VALUATION_SUMMARY_METHODS = [
  { id: "dcf", label: "DCF" },
  { id: "comps", label: "Comparable Companies" },
  { id: "historical", label: "Historical Valuation" },
] as const;
export type PresentationValuationSummaryMethod = (typeof PRESENTATION_VALUATION_SUMMARY_METHODS)[number]["id"];

interface BaseSlideConfig {
  id: string;
  enabled: boolean;
  title: string;
}

interface HistoricalSlideConfig extends BaseSlideConfig {
  historicalPeriod: SlidePeriod;
}

export interface TitleSlideConfig extends BaseSlideConfig {
  type: "title";
}

export interface CompanyOverviewSlideConfig extends HistoricalSlideConfig {
  type: "companyOverview";
  selectedMetrics: OverviewMetricId[];
  selectedCharts: TearSheetChartId[];
}

export interface FinancialPerformanceSlideConfig extends HistoricalSlideConfig {
  type: "financialPerformance";
  selectedMetrics: FinancialMetricId[];
  selectedChart: TearSheetChartId;
}

export interface ProfitabilitySlideConfig extends HistoricalSlideConfig {
  type: "profitability";
  selectedMetrics: ProfitabilityMetricId[];
  selectedChart: TearSheetChartId;
}

export interface FreeCashFlowSlideConfig extends HistoricalSlideConfig {
  type: "freeCashFlow";
  selectedMetrics: FcfMetricId[];
  selectedChart: TearSheetChartId;
}

export interface CapitalAllocationSlideConfig extends HistoricalSlideConfig {
  type: "capitalAllocation";
  selectedMetrics: CapitalAllocationMetricId[];
  selectedChart: TearSheetChartId;
}

export interface ShareCountSlideConfig extends HistoricalSlideConfig {
  type: "shareCount";
  selectedMetrics: ShareCountMetricId[];
  selectedChart: TearSheetChartId;
  shareBasis: SlideShareBasis;
}

export interface ValuationSlideConfig extends BaseSlideConfig {
  type: "valuation";
  selectedMetrics: ValuationMetricId[];
  valuationScenario: SlideValuationScenario;
}

export interface ValuationSummarySlideConfig extends BaseSlideConfig {
  type: "valuationSummary";
  selectedMethods: PresentationValuationSummaryMethod[];
}

export interface ComparableCompaniesSlideConfig extends BaseSlideConfig {
  type: "comparableCompanies";
  selectedMetrics: PresentationCompsMetricId[];
}

export interface HistoricalValuationSlideConfig extends BaseSlideConfig {
  type: "historicalValuation";
  metricId: HistoricalValuationMetricId;
  valuationPeriod: HistoricalValuationPeriod;
}

export interface DcfSensitivitySlideConfig extends BaseSlideConfig {
  type: "dcfSensitivity";
  scenarioId: ScenarioId;
  terminalMethod: TerminalMethod;
}

export type PresentationSlideConfig =
  | TitleSlideConfig
  | CompanyOverviewSlideConfig
  | FinancialPerformanceSlideConfig
  | ProfitabilitySlideConfig
  | FreeCashFlowSlideConfig
  | CapitalAllocationSlideConfig
  | ShareCountSlideConfig
  | ValuationSlideConfig
  | ValuationSummarySlideConfig
  | ComparableCompaniesSlideConfig
  | HistoricalValuationSlideConfig
  | DcfSensitivitySlideConfig;

export interface PresentationConfig {
  version: typeof PRESENTATION_CONFIG_VERSION;
  title: string;
  subtitle: string;
  companyTicker: string;
  slides: PresentationSlideConfig[];
  historicalPeriod: PresentationHistoricalPeriod;
  shareBasis: PresentationShareBasis;
  valuationScenario: PresentationValuationScenario;
  sourceDetail: PresentationSourceDetail;
}

const DEFAULT_TITLES: Record<PresentationSlideType, string> = {
  title: "Equity Research Presentation",
  companyOverview: "Company Overview",
  financialPerformance: "Financial Performance",
  profitability: "Profitability & Margins",
  freeCashFlow: "Free Cash Flow",
  capitalAllocation: "Capital Allocation",
  shareCount: "Share Count",
  valuationSummary: "Valuation Summary",
  comparableCompanies: "Comparable Companies",
  historicalValuation: "Historical Valuation",
  valuation: "Valuation",
  dcfSensitivity: "DCF Sensitivity",
};

export function defaultPresentationSlide(type: PresentationSlideType, id = `${type}-1`): PresentationSlideConfig {
  const base = { id, enabled: type !== "comparableCompanies", title: DEFAULT_TITLES[type] } as const;
  switch (type) {
    case "title": return { ...base, type: "title" };
    case "companyOverview": return {
      ...base,
      type: "companyOverview",
      historicalPeriod: "inherit",
      selectedMetrics: OVERVIEW_METRIC_OPTIONS.map(({ id: metricId }) => metricId),
      selectedCharts: ["revenueFcf"],
    };
    case "financialPerformance": return {
      ...base,
      type: "financialPerformance",
      historicalPeriod: "inherit",
      selectedMetrics: ["revenue", "operatingIncome", "netIncome", "freeCashFlow"],
      selectedChart: "financialPerformance",
    };
    case "profitability": return {
      ...base,
      type: "profitability",
      historicalPeriod: "inherit",
      selectedMetrics: ["grossMargin", "operatingMargin", "netMargin", "freeCashFlowMargin", "returnOnInvestedCapital"],
      selectedChart: "margins",
    };
    case "freeCashFlow": return {
      ...base,
      type: "freeCashFlow",
      historicalPeriod: "inherit",
      selectedMetrics: FCF_METRIC_OPTIONS.map(({ id: metricId }) => metricId),
      selectedChart: "freeCashFlow",
    };
    case "capitalAllocation": return {
      ...base,
      type: "capitalAllocation",
      historicalPeriod: "inherit",
      selectedMetrics: ["capex", "buybacks", "dividends", "acquisitions", "capexToRevenue", "capitalReturnYield"],
      selectedChart: "capitalAllocation",
    };
    case "shareCount": return {
      ...base,
      type: "shareCount",
      historicalPeriod: "inherit",
      selectedMetrics: SHARE_COUNT_METRIC_OPTIONS.map(({ id: metricId }) => metricId),
      selectedChart: "buybacksShares",
      shareBasis: "inherit",
    };
    case "valuation": return {
      ...base,
      type: "valuation",
      selectedMetrics: PRESENTATION_VALUATION_METRIC_OPTIONS.map(({ id: metricId }) => metricId),
      valuationScenario: "inherit",
    };
    case "valuationSummary": return {
      ...base,
      type: "valuationSummary",
      selectedMethods: PRESENTATION_VALUATION_SUMMARY_METHODS.map(({ id: methodId }) => methodId),
    };
    case "comparableCompanies": return {
      ...base,
      type: "comparableCompanies",
      selectedMetrics: [
        "marketCap",
        "revenueGrowth",
        "ebitdaMargin",
        "enterpriseValueToRevenue",
        "enterpriseValueToEbitda",
        "priceToEarnings",
      ],
    };
    case "historicalValuation": return {
      ...base,
      type: "historicalValuation",
      metricId: "enterpriseValueToRevenue",
      valuationPeriod: "5Y",
    };
    case "dcfSensitivity": return {
      ...base,
      type: "dcfSensitivity",
      scenarioId: "base",
      terminalMethod: "perpetuityGrowth",
    };
  }
}

export function defaultPresentationConfig(ticker: string): PresentationConfig {
  return {
    version: PRESENTATION_CONFIG_VERSION,
    title: "Equity Research Presentation",
    subtitle: "Company Analysis",
    companyTicker: ticker.toUpperCase(),
    slides: PRESENTATION_SLIDE_TYPES.map(({ id }, index) => defaultPresentationSlide(id, `${id}-${index + 1}`)),
    historicalPeriod: 5,
    shareBasis: "splitAdjusted",
    valuationScenario: "all",
    sourceDetail: "compact",
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function enumValue<T extends string | number>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? value as T : fallback;
}

function textValue(value: unknown, fallback: string, maxLength = 100): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : fallback;
}

function optionalText(value: unknown, fallback: string, maxLength = 140): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : fallback;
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

function uniqueSlideId(type: PresentationSlideType, requested: unknown, used: Set<string>): string {
  const sanitized = typeof requested === "string"
    ? requested.trim().replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 64)
    : "";
  if (sanitized && !used.has(sanitized)) return sanitized;
  let index = 1;
  while (used.has(`${type}-${index}`)) index += 1;
  return `${type}-${index}`;
}

const OVERVIEW_CHARTS = PRESENTATION_CHART_OPTIONS.filter(({ id }) =>
  ["revenue", "revenueFcf", "financialPerformance", "margins"].includes(id),
);
const FINANCIAL_CHARTS = PRESENTATION_CHART_OPTIONS.filter(({ id }) =>
  ["financialPerformance", "revenue", "revenueNetIncome", "revenueFcf"].includes(id),
);
const PROFITABILITY_CHARTS = PRESENTATION_CHART_OPTIONS.filter(({ id }) => id === "margins");
const FCF_CHARTS = PRESENTATION_CHART_OPTIONS.filter(({ id }) => ["freeCashFlow", "revenueFcf"].includes(id));
const CAPITAL_CHARTS = PRESENTATION_CHART_OPTIONS.filter(({ id }) => id === "capitalAllocation");
const SHARE_CHARTS = PRESENTATION_CHART_OPTIONS.filter(({ id }) => ["shareCount", "buybacksShares"].includes(id));

function sanitizeSlide(raw: unknown, used: Set<string>): PresentationSlideConfig | null {
  if (!isRecord(raw)) return null;
  const type = enumValue(raw.type, PRESENTATION_SLIDE_TYPES.map(({ id }) => id), "" as PresentationSlideType);
  if (!type) return null;
  const fallback = defaultPresentationSlide(type);
  const id = uniqueSlideId(type, raw.id, used);
  used.add(id);
  const common = {
    id,
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : fallback.enabled,
    title: textValue(raw.title, fallback.title, 80),
  };
  const historicalPeriod = enumValue(raw.historicalPeriod, ["inherit", 3, 5, 10] as const, "inherit");

  switch (type) {
    case "title": return { ...common, type: "title" };
    case "companyOverview": {
      const defaults = fallback as CompanyOverviewSlideConfig;
      return {
        ...common,
        type: "companyOverview",
        historicalPeriod,
        selectedMetrics: selectedIds(raw.selectedMetrics, OVERVIEW_METRIC_OPTIONS, defaults.selectedMetrics, 8),
        selectedCharts: selectedIds(raw.selectedCharts, OVERVIEW_CHARTS, defaults.selectedCharts, 2),
      };
    }
    case "financialPerformance": {
      const defaults = fallback as FinancialPerformanceSlideConfig;
      return {
        ...common,
        type: "financialPerformance",
        historicalPeriod,
        selectedMetrics: selectedIds(raw.selectedMetrics, FINANCIAL_METRIC_OPTIONS, defaults.selectedMetrics, 6),
        selectedChart: enumValue(raw.selectedChart, FINANCIAL_CHARTS.map(({ id }) => id), defaults.selectedChart),
      };
    }
    case "profitability": {
      const defaults = fallback as ProfitabilitySlideConfig;
      return {
        ...common,
        type: "profitability",
        historicalPeriod,
        selectedMetrics: selectedIds(raw.selectedMetrics, PROFITABILITY_METRIC_OPTIONS, defaults.selectedMetrics, 6),
        selectedChart: enumValue(raw.selectedChart, PROFITABILITY_CHARTS.map(({ id }) => id), defaults.selectedChart),
      };
    }
    case "freeCashFlow": {
      const defaults = fallback as FreeCashFlowSlideConfig;
      return {
        ...common,
        type: "freeCashFlow",
        historicalPeriod,
        selectedMetrics: selectedIds(raw.selectedMetrics, FCF_METRIC_OPTIONS, defaults.selectedMetrics, 5),
        selectedChart: enumValue(raw.selectedChart, FCF_CHARTS.map(({ id }) => id), defaults.selectedChart),
      };
    }
    case "capitalAllocation": {
      const defaults = fallback as CapitalAllocationSlideConfig;
      return {
        ...common,
        type: "capitalAllocation",
        historicalPeriod,
        selectedMetrics: selectedIds(raw.selectedMetrics, CAPITAL_ALLOCATION_METRIC_OPTIONS, defaults.selectedMetrics, 7),
        selectedChart: enumValue(raw.selectedChart, CAPITAL_CHARTS.map(({ id }) => id), defaults.selectedChart),
      };
    }
    case "shareCount": {
      const defaults = fallback as ShareCountSlideConfig;
      return {
        ...common,
        type: "shareCount",
        historicalPeriod,
        selectedMetrics: selectedIds(raw.selectedMetrics, SHARE_COUNT_METRIC_OPTIONS, defaults.selectedMetrics, 5),
        selectedChart: enumValue(raw.selectedChart, SHARE_CHARTS.map(({ id }) => id), defaults.selectedChart),
        shareBasis: enumValue(raw.shareBasis, ["inherit", "splitAdjusted", "asReported"] as const, defaults.shareBasis),
      };
    }
    case "valuation": {
      const defaults = fallback as ValuationSlideConfig;
      return {
        ...common,
        type: "valuation",
        selectedMetrics: selectedIds(raw.selectedMetrics, PRESENTATION_VALUATION_METRIC_OPTIONS, defaults.selectedMetrics, 7),
        valuationScenario: enumValue(raw.valuationScenario, ["inherit", "bear", "base", "bull", "all"] as const, defaults.valuationScenario),
      };
    }
    case "valuationSummary": {
      const defaults = fallback as ValuationSummarySlideConfig;
      return {
        ...common,
        type: "valuationSummary",
        selectedMethods: selectedIds(
          raw.selectedMethods,
          PRESENTATION_VALUATION_SUMMARY_METHODS,
          defaults.selectedMethods,
          PRESENTATION_VALUATION_SUMMARY_METHODS.length,
        ),
      };
    }
    case "comparableCompanies": {
      const defaults = fallback as ComparableCompaniesSlideConfig;
      return {
        ...common,
        type: "comparableCompanies",
        selectedMetrics: selectedIds(
          raw.selectedMetrics,
          PRESENTATION_COMPS_METRIC_OPTIONS,
          defaults.selectedMetrics,
          7,
        ),
      };
    }
    case "historicalValuation": {
      const defaults = fallback as HistoricalValuationSlideConfig;
      return {
        ...common,
        type: "historicalValuation",
        metricId: enumValue(
          raw.metricId,
          PRESENTATION_HISTORICAL_VALUATION_OPTIONS.map(({ id: metricId }) => metricId),
          defaults.metricId,
        ),
        valuationPeriod: enumValue(raw.valuationPeriod, ["1Y", "3Y", "5Y", "max"] as const, defaults.valuationPeriod),
      };
    }
    case "dcfSensitivity": {
      const defaults = fallback as DcfSensitivitySlideConfig;
      return {
        ...common,
        type: "dcfSensitivity",
        scenarioId: enumValue(raw.scenarioId, ["bear", "base", "bull"] as const, defaults.scenarioId),
        terminalMethod: enumValue(raw.terminalMethod, ["perpetuityGrowth", "exitMultiple"] as const, defaults.terminalMethod),
      };
    }
  }
}

export function migratePresentationConfig(value: unknown, ticker: string): PresentationConfig {
  const fallback = defaultPresentationConfig(ticker);
  if (!isRecord(value)) return fallback;
  if (typeof value.version === "number" && value.version > PRESENTATION_CONFIG_VERSION) return fallback;

  const used = new Set<string>();
  const slides = Array.isArray(value.slides)
    ? value.slides.map((slide) => sanitizeSlide(slide, used)).filter((slide): slide is PresentationSlideConfig => Boolean(slide)).slice(0, 20)
    : fallback.slides;

  return {
    version: PRESENTATION_CONFIG_VERSION,
    title: textValue(value.title, fallback.title, 100),
    subtitle: optionalText(value.subtitle, fallback.subtitle, 140),
    companyTicker: ticker.toUpperCase(),
    slides: slides.length ? slides : fallback.slides,
    historicalPeriod: enumValue(value.historicalPeriod, [3, 5, 10] as const, fallback.historicalPeriod),
    shareBasis: enumValue(value.shareBasis, ["splitAdjusted", "asReported"] as const, fallback.shareBasis),
    valuationScenario: enumValue(value.valuationScenario, ["bear", "base", "bull", "all"] as const, fallback.valuationScenario),
    sourceDetail: enumValue(value.sourceDetail, ["compact", "detailed"] as const, fallback.sourceDetail),
  };
}

function nextId(slides: PresentationSlideConfig[], type: PresentationSlideType): string {
  const used = new Set(slides.map(({ id }) => id));
  return uniqueSlideId(type, null, used);
}

export function addPresentationSlide(config: PresentationConfig, type: PresentationSlideType): PresentationConfig {
  return { ...config, slides: [...config.slides, defaultPresentationSlide(type, nextId(config.slides, type))] };
}

export function removePresentationSlide(config: PresentationConfig, id: string): PresentationConfig {
  if (config.slides.length <= 1) return config;
  return { ...config, slides: config.slides.filter((slide) => slide.id !== id) };
}

export function duplicatePresentationSlide(config: PresentationConfig, id: string): PresentationConfig {
  const index = config.slides.findIndex((slide) => slide.id === id);
  if (index < 0 || config.slides.length >= 20) return config;
  const source = structuredClone(config.slides[index]);
  source.id = nextId(config.slides, source.type);
  source.title = `${source.title} Copy`.slice(0, 80);
  const slides = [...config.slides];
  slides.splice(index + 1, 0, source);
  return { ...config, slides };
}

export function movePresentationSlide(config: PresentationConfig, id: string, direction: -1 | 1): PresentationConfig {
  const index = config.slides.findIndex((slide) => slide.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= config.slides.length) return config;
  const slides = [...config.slides];
  [slides[index], slides[target]] = [slides[target], slides[index]];
  return { ...config, slides };
}

export function resetPresentationSlide(config: PresentationConfig, id: string): PresentationConfig {
  return {
    ...config,
    slides: config.slides.map((slide) => slide.id === id ? defaultPresentationSlide(slide.type, slide.id) : slide),
  };
}
