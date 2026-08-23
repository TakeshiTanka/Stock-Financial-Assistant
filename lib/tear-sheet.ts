import type { ChartKind, SeriesInput } from "@/lib/chart-theme";
import {
  formatFiscalYearEnd,
  formatFormerNames,
  formatHeadquarters,
  formatIncorporation,
  type ResearchValueFormat,
} from "@/lib/format";
import type { CompanyOverview, ResearchSignal } from "@/lib/overview";
import {
  defaultTearSheetConfig,
  migrateTearSheetConfig,
  type CapitalStructureMetricId,
  type FinancialMetricId,
  type GrowthMetricId,
  type ProfitabilityMetricId,
  type TearSheetChartId,
  type TearSheetConfig,
  type TearSheetHistoricalPeriod,
  type TearSheetSectionId,
  type ValuationMetricId,
} from "@/lib/tear-sheet-config";

export type TearSheetFormat = ResearchValueFormat;

export interface TearSheetValue {
  label: string;
  value: number | null;
  format: TearSheetFormat;
}

export interface TearSheetFinancialRow {
  key: string;
  label: string;
  sourceKind: "item" | "metric";
  format: TearSheetFormat;
  values: Array<number | null>;
}

export interface TearSheetChart {
  id: TearSheetChartId;
  title: string;
  kind: ChartKind;
  categories: string[];
  series: SeriesInput[];
  ariaLabel: string;
}

export interface TearSheetData {
  overview: CompanyOverview;
}

export interface TearSheetViewModel {
  config: TearSheetConfig;
  ticker: string;
  companyName: string;
  exchange: string | null;
  industry: string | null;
  fiscalYearEnd: string | null;
  market: TearSheetValue[];
  profile: Array<{ label: string; value: string }>;
  sectionOrder: TearSheetSectionId[];
  enabledSections: TearSheetSectionId[];
  financial: {
    periodKeys: string[];
    periodLabels: string[];
    rows: TearSheetFinancialRow[];
  };
  keyMetrics: Array<{
    id: "growth" | "profitability" | "capitalStructure" | "valuation";
    title: string;
    note: string | null;
    values: TearSheetValue[];
  }>;
  dcf: CompanyOverview["valuation"]["dcf"];
  dcfStatus: string;
  dcfUpside: { label: string; value: number | null };
  capitalAllocation: CompanyOverview["capitalAllocation"]["years"][number] | null;
  shareCounts: {
    latestDiluted: number | null;
    changes: CompanyOverview["shareCounts"]["changes"];
    splitsKnown: boolean;
    splitAdjusted: boolean;
    basis: TearSheetConfig["shareBasis"];
  };
  charts: TearSheetChart[];
  signals: ResearchSignal[];
  sourceDisclosure: string[];
  period: {
    requested: TearSheetHistoricalPeriod;
    actual: number;
    notice: string | null;
  };
  warnings: string[];
}

type MetricOption<T extends string> = {
  id: T;
  label: string;
  value: number | null;
  format: TearSheetFormat;
};

const presentValues = (values: TearSheetValue[]) =>
  values.filter((item) => item.value !== null && Number.isFinite(item.value));

const selectValues = <T extends string>(selected: T[], options: Array<MetricOption<T>>): TearSheetValue[] => {
  const byId = new Map(options.map((option) => [option.id, option]));
  return presentValues(selected.map((id) => byId.get(id)).filter((item): item is MetricOption<T> => Boolean(item)));
};

export function buildTearSheetData(overview: CompanyOverview): TearSheetData {
  return { overview };
}

/** The validated static document is exactly the version-one default configuration. */
export function buildTearSheetViewModel(overview: CompanyOverview): TearSheetViewModel {
  return buildConfiguredTearSheetViewModel(buildTearSheetData(overview), defaultTearSheetConfig());
}

/**
 * Select and organize an already-resolved CompanyOverview. This function does
 * no financial arithmetic: configuration only filters, orders, and chooses
 * between canonical reported/adjusted series.
 */
export function buildConfiguredTearSheetViewModel(
  data: TearSheetData,
  inputConfig: TearSheetConfig,
): TearSheetViewModel {
  const overview = data.overview;
  const config = migrateTearSheetConfig(inputConfig);
  const historyStart = Math.max(overview.history.periods.length - config.historicalPeriod, 0);
  const periods = overview.history.periods.slice(historyStart);
  const recent = (values: Array<number | null>) => values.slice(historyStart);
  const profile = overview.profile;
  const profileItems = [
    { label: "SIC", value: profile.sic ?? null },
    { label: "Incorporated", value: formatIncorporation(profile) },
    { label: "Headquarters", value: formatHeadquarters(profile.businessAddress) },
    { label: "Former Name", value: formatFormerNames(profile, 1) },
    { label: "CIK", value: profile.cik },
  ].filter((item): item is { label: string; value: string } => Boolean(item.value));

  const epsSeries = config.shareBasis === "asReported"
    ? overview.history.dilutedEpsReported
    : overview.history.dilutedEps;
  const shareSeries = config.shareBasis === "asReported"
    ? overview.history.dilutedSharesReported
    : overview.history.dilutedShares;

  const financialOptions: Array<{
    id: FinancialMetricId;
    key: string;
    label: string;
    sourceKind: "item" | "metric";
    format: TearSheetFormat;
    values: Array<number | null>;
  }> = [
    { id: "revenue", key: "revenue", label: "Revenue", sourceKind: "item", format: "currency", values: overview.history.revenue },
    { id: "revenueGrowth", key: "revenueGrowth", label: "Revenue Growth", sourceKind: "metric", format: "percent", values: overview.history.revenueGrowth },
    { id: "operatingIncome", key: "operatingIncome", label: "Operating Income", sourceKind: "item", format: "currency", values: overview.history.operatingIncome },
    { id: "operatingMargin", key: "operatingMargin", label: "Operating Margin", sourceKind: "metric", format: "percent", values: overview.history.operatingMargin },
    { id: "netIncome", key: "netIncome", label: "Net Income", sourceKind: "item", format: "currency", values: overview.history.netIncome },
    { id: "dilutedEps", key: config.shareBasis === "asReported" ? "epsDiluted" : "dilutedEps", label: `Diluted EPS${config.shareBasis === "splitAdjusted" ? "*" : ""}`, sourceKind: config.shareBasis === "asReported" ? "item" : "metric", format: "perShare", values: epsSeries },
    { id: "operatingCashFlow", key: "operatingCashFlow", label: "Operating Cash Flow", sourceKind: "item", format: "currency", values: overview.history.operatingCashFlow },
    { id: "freeCashFlow", key: "freeCashFlow", label: "Free Cash Flow", sourceKind: "metric", format: "currency", values: overview.history.freeCashFlow },
    { id: "freeCashFlowMargin", key: "fcfMargin", label: "FCF Margin", sourceKind: "metric", format: "percent", values: overview.history.freeCashFlowMargin },
  ];
  const financialById = new Map(financialOptions.map((option) => [option.id, option]));
  const financialRows = config.selectedMetrics.financialSummary
    .map((id) => financialById.get(id))
    .filter((row): row is NonNullable<typeof row> => Boolean(row))
    .map((row) => ({ ...row, values: recent(row.values) }))
    .filter((row) => row.values.some((value) => value !== null));

  const scenarioValue = (id: "bear" | "base" | "bull") =>
    overview.valuation.dcf?.scenarios.find((scenario) => scenario.id === id)?.impliedSharePrice ?? null;
  const keyMetrics = [
    {
      id: "growth" as const,
      title: "Growth",
      enabled: config.metricGroups.growth,
      note: null,
      values: selectValues<GrowthMetricId>(config.selectedMetrics.growth, [
        { id: "revenueYoy", label: "Revenue YoY", value: overview.growth.revenueYoy, format: "percent" },
        { id: "revenue3yCagr", label: "Revenue 3Y CAGR", value: overview.growth.revenue3yCagr, format: "percent" },
        { id: "revenue5yCagr", label: "Revenue 5Y CAGR", value: overview.growth.revenue5yCagr, format: "percent" },
        { id: "epsYoy", label: "EPS YoY", value: overview.growth.epsYoy, format: "percent" },
        { id: "freeCashFlowYoy", label: "FCF YoY", value: overview.growth.freeCashFlowYoy, format: "percent" },
        { id: "dilutedSharesYoy", label: "Diluted Shares YoY", value: overview.growth.dilutedSharesYoy, format: "percent" },
      ]),
    },
    {
      id: "profitability" as const,
      title: "Profitability",
      enabled: config.metricGroups.profitability,
      note: null,
      values: selectValues<ProfitabilityMetricId>(config.selectedMetrics.profitability, [
        { id: "grossMargin", label: "Gross Margin", value: overview.profitability.grossMargin, format: "percent" },
        { id: "operatingMargin", label: "Operating Margin", value: overview.profitability.operatingMargin, format: "percent" },
        { id: "ebitdaMargin", label: "EBITDA Margin", value: overview.profitability.ebitdaMargin, format: "percent" },
        { id: "netMargin", label: "Net Margin", value: overview.profitability.netMargin, format: "percent" },
        { id: "freeCashFlowMargin", label: "FCF Margin", value: overview.profitability.freeCashFlowMargin, format: "percent" },
        { id: "returnOnAssets", label: "ROA", value: overview.profitability.returnOnAssets, format: "percent" },
        { id: "returnOnEquity", label: "ROE", value: overview.profitability.returnOnEquity, format: "percent" },
        { id: "returnOnInvestedCapital", label: "ROIC", value: overview.profitability.returnOnInvestedCapital, format: "percent" },
      ]),
    },
    {
      id: "capitalStructure" as const,
      title: "Capital Structure",
      enabled: config.metricGroups.capitalStructure,
      note: overview.capitalStructure.status,
      values: selectValues<CapitalStructureMetricId>(config.selectedMetrics.capitalStructure, [
        { id: "cashAndInvestments", label: "Cash & Investments", value: overview.financial.cashAndInvestments, format: "currency" },
        { id: "debt", label: "Debt", value: overview.financial.debt, format: "currency" },
        { id: "netDebt", label: "Net Debt / (Cash)", value: overview.financial.netDebt, format: "currency" },
        { id: "netDebtToEbitda", label: "Net Debt / EBITDA", value: overview.capitalStructure.netDebtToEbitda, format: "multiple" },
        { id: "debtToEquity", label: "Debt / Equity", value: overview.capitalStructure.debtToEquity, format: "ratio" },
      ]),
    },
    {
      id: "valuation" as const,
      title: "Valuation",
      enabled: config.metricGroups.valuation,
      note: overview.market.enterpriseValueStatus,
      values: selectValues<ValuationMetricId>(config.selectedMetrics.valuation, [
        { id: "priceToEarnings", label: "P / E", value: overview.valuation.priceToEarnings, format: "multiple" },
        { id: "enterpriseValueToRevenue", label: "EV / Revenue", value: overview.valuation.enterpriseValueToRevenue, format: "multiple" },
        { id: "enterpriseValueToEbitda", label: "EV / EBITDA", value: overview.valuation.enterpriseValueToEbitda, format: "multiple" },
        { id: "priceToFreeCashFlow", label: "P / FCF", value: overview.valuation.priceToFreeCashFlow, format: "multiple" },
        { id: "freeCashFlowYield", label: "FCF Yield", value: overview.valuation.freeCashFlowYield, format: "percent" },
        { id: "dcfBear", label: "DCF Bear", value: scenarioValue("bear"), format: "perShare" },
        { id: "dcfBase", label: "DCF Base", value: scenarioValue("base"), format: "perShare" },
        { id: "dcfBull", label: "DCF Bull", value: scenarioValue("bull"), format: "perShare" },
      ]),
    },
  ].filter((group) => group.enabled && (group.values.length > 0 || group.note !== null));

  const allocationByYear = new Map(
    overview.capitalAllocation.years.map((year) => [year.fiscalYear, year]),
  );
  const capitalSeries = (read: (year: CompanyOverview["capitalAllocation"]["years"][number]) => number | null) =>
    periods.map((period) => {
      const year = allocationByYear.get(period.fiscalYear);
      return year ? read(year) : null;
    });
  const categories = periods.map((period) => `FY${period.fiscalYear}`);
  const chartCandidates = buildChartCandidates({
    ticker: profile.ticker,
    categories,
    revenue: recent(overview.history.revenue),
    netIncome: recent(overview.history.netIncome),
    freeCashFlow: recent(overview.history.freeCashFlow),
    grossMargin: recent(overview.history.grossMargin),
    operatingMargin: recent(overview.history.operatingMargin),
    freeCashFlowMargin: recent(overview.history.freeCashFlowMargin),
    dilutedShares: recent(shareSeries),
    capex: capitalSeries((year) => year.uses.capex),
    buybacks: capitalSeries((year) => year.uses.buybacks),
    dividends: capitalSeries((year) => year.uses.dividends),
    acquisitions: capitalSeries((year) => year.uses.acquisitions),
  });
  const chartById = new Map(chartCandidates.map((chart) => [chart.id, chart]));
  const charts = config.selectedCharts
    .map((id) => chartById.get(id))
    .filter((chart): chart is TearSheetChart => Boolean(chart))
    .filter((chart) => chart.series.some((series) => series.values.some((value) => value !== null)));

  const dcf = filterDcfScenarios(overview.valuation.dcf, config.valuationScenario);
  const emphasizedScenario = config.valuationScenario === "all"
    ? overview.valuation.dcf?.scenarios.find((scenario) => scenario.id === "base")
    : overview.valuation.dcf?.scenarios.find((scenario) => scenario.id === config.valuationScenario);
  const basisYears = overview.shareCounts.years;
  const latestBasisShares = config.shareBasis === "asReported"
    ? basisYears.at(-1)?.reported.sharesDiluted ?? null
    : basisYears.at(-1)?.adjusted.sharesDiluted ?? null;
  const changes = config.shareBasis === "asReported"
    ? overview.shareCounts.reportedChanges
    : overview.shareCounts.changes;

  const actualPeriod = periods.length;
  const periodNotice = actualPeriod < config.historicalPeriod
    ? `${config.historicalPeriod}Y requested; ${actualPeriod} fiscal ${actualPeriod === 1 ? "year is" : "years are"} available.`
    : null;
  const keyMetricWarnings = ([
    { id: "growth", label: "Growth", enabled: config.metricGroups.growth, selected: config.selectedMetrics.growth.length },
    { id: "profitability", label: "Profitability", enabled: config.metricGroups.profitability, selected: config.selectedMetrics.profitability.length },
    { id: "capitalStructure", label: "Capital Structure", enabled: config.metricGroups.capitalStructure, selected: config.selectedMetrics.capitalStructure.length },
    { id: "valuation", label: "Valuation", enabled: config.metricGroups.valuation, selected: config.selectedMetrics.valuation.length },
  ] as const).flatMap((group) => {
    if (!group.enabled) return [];
    const available = keyMetrics.find((item) => item.id === group.id)?.values.length ?? 0;
    return available < group.selected
      ? [`${group.label}: ${group.selected - available} selected ${group.selected - available === 1 ? "metric is" : "metrics are"} unavailable for this issuer.`]
      : [];
  });
  const warnings = [
    periodNotice,
    financialRows.length < config.selectedMetrics.financialSummary.length
      ? "One or more selected financial-summary metrics are unavailable for this issuer."
      : null,
    charts.length < config.selectedCharts.length
      ? "One or more selected charts have insufficient issuer data and were omitted."
      : null,
    config.shareBasis === "asReported" && overview.shareCounts.splitAdjusted
      ? "As-reported share history spans a reported stock split and is not directly comparable across all periods."
      : null,
    ...keyMetricWarnings,
  ].filter((warning): warning is string => Boolean(warning));

  const enabledSections = config.sections.filter((section) => section.enabled).map((section) => section.id);
  return {
    config,
    ticker: profile.ticker,
    companyName: profile.name,
    exchange: profile.exchange ?? null,
    industry: profile.sicDescription ?? null,
    fiscalYearEnd: formatFiscalYearEnd(profile.fiscalYearEnd),
    market: [
      { label: "Price", value: overview.market.price, format: "perShare" },
      { label: "Market Cap", value: overview.market.marketCap, format: "currency" },
      { label: "Enterprise Value", value: overview.market.enterpriseValue, format: "currency" },
      { label: "1Y Performance", value: overview.market.change1y, format: "percent" },
    ],
    profile: profileItems,
    sectionOrder: config.sections.map((section) => section.id),
    enabledSections,
    financial: {
      periodKeys: periods.map((period) => period.key),
      periodLabels: categories,
      rows: financialRows,
    },
    keyMetrics,
    dcf,
    dcfStatus: overview.valuation.dcfStatus,
    dcfUpside: {
      label: `${emphasizedScenario?.label ?? "Base"} Upside`,
      value: emphasizedScenario?.upside ?? overview.valuation.dcf?.upside ?? null,
    },
    capitalAllocation: overview.capitalAllocation.years.at(-1) ?? null,
    shareCounts: {
      latestDiluted: latestBasisShares,
      changes,
      splitsKnown: overview.shareCounts.splitsKnown,
      splitAdjusted: overview.shareCounts.splitAdjusted,
      basis: config.shareBasis,
    },
    charts,
    signals: overview.signals.slice(0, 3),
    sourceDisclosure: sourceDisclosure(overview, config),
    period: { requested: config.historicalPeriod, actual: actualPeriod, notice: periodNotice },
    warnings,
  };
}

export function availableHistoricalPeriods(
  data: TearSheetData,
  config: TearSheetConfig,
): TearSheetHistoricalPeriod[] {
  const overview = data.overview;
  const financialSeries: Record<FinancialMetricId, Array<number | null>> = {
    revenue: overview.history.revenue,
    revenueGrowth: overview.history.revenueGrowth,
    operatingIncome: overview.history.operatingIncome,
    operatingMargin: overview.history.operatingMargin,
    netIncome: overview.history.netIncome,
    dilutedEps: config.shareBasis === "asReported" ? overview.history.dilutedEpsReported : overview.history.dilutedEps,
    operatingCashFlow: overview.history.operatingCashFlow,
    freeCashFlow: overview.history.freeCashFlow,
    freeCashFlowMargin: overview.history.freeCashFlowMargin,
  };
  const allocationByYear = new Map(
    overview.capitalAllocation.years.map((year) => [year.fiscalYear, year]),
  );
  const allocationSeries = (key: "capex" | "buybacks" | "dividends") =>
    overview.history.periods.map((period) => allocationByYear.get(period.fiscalYear)?.uses[key] ?? null);
  const chartRequirements: Record<TearSheetChartId, Array<Array<number | null>>> = {
    financialPerformance: [overview.history.revenue, overview.history.netIncome, overview.history.freeCashFlow],
    revenue: [overview.history.revenue],
    revenueNetIncome: [overview.history.revenue, overview.history.netIncome],
    revenueFcf: [overview.history.revenue, overview.history.freeCashFlow],
    margins: [overview.history.grossMargin, overview.history.operatingMargin, overview.history.freeCashFlowMargin],
    freeCashFlow: [overview.history.freeCashFlow],
    shareCount: [config.shareBasis === "asReported" ? overview.history.dilutedSharesReported : overview.history.dilutedShares],
    capitalAllocation: [allocationSeries("capex"), allocationSeries("buybacks"), allocationSeries("dividends")],
    buybacksShares: [allocationSeries("buybacks"), config.shareBasis === "asReported" ? overview.history.dilutedSharesReported : overview.history.dilutedShares],
  };
  return ([3, 5, 10] as const).filter((period) => {
    if (overview.history.periods.length < period) return false;
    const minimum = period === 10 ? 8 : period - 1;
    const financialsAvailable = config.selectedMetrics.financialSummary.every((id) =>
      financialSeries[id].slice(-period).filter((value) => value !== null).length >= minimum,
    );
    const chartsAvailable = config.selectedCharts.every((id) =>
      chartRequirements[id].every(
        (values) => values.slice(-period).filter((value) => value !== null).length >= minimum,
      ),
    );
    return financialsAvailable && chartsAvailable;
  });
}

function filterDcfScenarios(
  dcf: CompanyOverview["valuation"]["dcf"],
  scenario: TearSheetConfig["valuationScenario"],
): CompanyOverview["valuation"]["dcf"] {
  if (!dcf || scenario === "all") return dcf;
  return { ...dcf, scenarios: dcf.scenarios.filter((item) => item.id === scenario) };
}

function sourceDisclosure(overview: CompanyOverview, config: TearSheetConfig): string[] {
  const compact = [
    `Sources: SEC EDGAR/XBRL filings and ${overview.market.priceSource ?? "supplementary market data where available"}.`,
    "Calculated metrics use canonical resolved financial data; per-share analytics follow the selected share basis.",
  ];
  if (config.sourceDetail === "compact") return compact;
  return [
    compact[0],
    "Financial statements are shown as reported unless explicitly marked as calculated.",
    config.shareBasis === "splitAdjusted"
      ? "* Historical diluted EPS and share-count analytics are restated for reported stock splits where split history is available."
      : "Historical diluted EPS and share counts are shown as filed; periods spanning a stock split may not be directly comparable.",
    "Calculated metrics are derived from canonical resolved financial data; select a financial-table value online to inspect its source.",
  ];
}

function buildChartCandidates(input: {
  ticker: string;
  categories: string[];
  revenue: Array<number | null>;
  netIncome: Array<number | null>;
  freeCashFlow: Array<number | null>;
  grossMargin: Array<number | null>;
  operatingMargin: Array<number | null>;
  freeCashFlowMargin: Array<number | null>;
  dilutedShares: Array<number | null>;
  capex: Array<number | null>;
  buybacks: Array<number | null>;
  dividends: Array<number | null>;
  acquisitions: Array<number | null>;
}): TearSheetChart[] {
  const chart = (
    id: TearSheetChartId,
    title: string,
    kind: ChartKind,
    series: SeriesInput[],
  ): TearSheetChart => ({
    id,
    title,
    kind,
    categories: input.categories,
    series,
    ariaLabel: `${input.ticker} ${title.toLowerCase()} chart over ${input.categories.length} fiscal years`,
  });
  const currency = (name: string, values: Array<number | null>): SeriesInput => ({ name, values, unit: "currency" });
  const percent = (name: string, values: Array<number | null>): SeriesInput => ({ name, values, unit: "percent" });
  return [
    chart("financialPerformance", "Revenue, Earnings & Free Cash Flow", "bar", [currency("Revenue", input.revenue), currency("Net Income", input.netIncome), currency("Free Cash Flow", input.freeCashFlow)]),
    chart("revenue", "Revenue", "bar", [currency("Revenue", input.revenue)]),
    chart("revenueNetIncome", "Revenue & Net Income", "bar", [currency("Revenue", input.revenue), currency("Net Income", input.netIncome)]),
    chart("revenueFcf", "Revenue & Free Cash Flow", "bar", [currency("Revenue", input.revenue), currency("Free Cash Flow", input.freeCashFlow)]),
    chart("margins", "Margin Profile", "line", [percent("Gross Margin", input.grossMargin), percent("Operating Margin", input.operatingMargin), percent("FCF Margin", input.freeCashFlowMargin)]),
    chart("freeCashFlow", "Free Cash Flow", "bar", [currency("Free Cash Flow", input.freeCashFlow)]),
    chart("shareCount", "Diluted Weighted Average Shares", "line", [{ name: "Diluted Shares", values: input.dilutedShares, unit: "shares" }]),
    chart("capitalAllocation", "Capital Allocation", "bar", [currency("CapEx", input.capex), currency("Buybacks", input.buybacks), currency("Dividends", input.dividends), currency("Acquisitions", input.acquisitions)]),
    chart("buybacksShares", "Buybacks vs Diluted Shares", "line", [currency("Buybacks", input.buybacks), { name: "Diluted Shares", values: input.dilutedShares, unit: "shares" }]),
  ];
}
