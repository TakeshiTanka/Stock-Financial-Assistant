import type { CompanyOverview } from "@/lib/overview";
import type { CompanyData } from "@/lib/company-data";
import { buildCompanyOverview } from "@/lib/overview";
import {
  type CapitalAllocationMetricId,
  type CompanyOverviewSlideConfig,
  type FcfMetricId,
  type FreeCashFlowSlideConfig,
  type PresentationConfig,
  type PresentationHistoricalPeriod,
  type PresentationSlideConfig,
  type PresentationSlideType,
  type ComparableCompaniesSlideConfig,
  type HistoricalValuationSlideConfig,
  type ValuationSummarySlideConfig,
  type ShareCountMetricId,
  type ShareCountSlideConfig,
  defaultPresentationConfig,
  migratePresentationConfig,
} from "@/lib/presentation-config";
import {
  availableHistoricalPeriods,
  buildConfiguredTearSheetViewModel,
  buildTearSheetData,
  type TearSheetChart,
  type TearSheetData,
  type TearSheetFinancialRow,
  type TearSheetFormat,
  type TearSheetValue,
  type TearSheetViewModel,
} from "@/lib/tear-sheet";
import {
  defaultTearSheetConfig,
  type FinancialMetricId,
  type TearSheetConfig,
} from "@/lib/tear-sheet-config";
import {
  buildPresentationCompsModel,
  buildPresentationHistoricalModel,
  buildPresentationValuationData,
  buildPresentationValuationSummary,
  type PresentationCompsModel,
  type PresentationHistoricalModel,
  type PresentationSensitivityMatrix,
  type PresentationValuationData,
  type PresentationValuationSummary,
} from "@/lib/presentation-valuation";

export interface PresentationData {
  overview: CompanyOverview;
  tearSheet: TearSheetData;
  valuation?: PresentationValuationData;
}

export interface PresentationTableRow extends Omit<TearSheetFinancialRow, "sourceKind"> {
  sourceKind: "item" | "metric" | null;
}

export interface PresentationTable {
  periodKeys: string[];
  periodLabels: string[];
  rows: PresentationTableRow[];
}

export interface PresentationSlideViewModel {
  id: string;
  type: PresentationSlideType;
  enabled: boolean;
  title: string;
  config: PresentationSlideConfig;
  metrics: TearSheetValue[];
  market: TearSheetValue[];
  profile: Array<{ label: string; value: string }>;
  table: PresentationTable | null;
  charts: TearSheetChart[];
  dcf: CompanyOverview["valuation"]["dcf"];
  dcfStatus: string;
  dcfUpside: TearSheetViewModel["dcfUpside"];
  shareCounts: TearSheetViewModel["shareCounts"];
  sourceDisclosure: string[];
  period: TearSheetViewModel["period"];
  warnings: string[];
  comps: PresentationCompsModel | null;
  historicalValuation: PresentationHistoricalModel | null;
  sensitivity: PresentationSensitivityMatrix | null;
  valuationSummary: PresentationValuationSummary | null;
}

export interface PresentationViewModel {
  config: PresentationConfig;
  ticker: string;
  companyName: string;
  exchange: string | null;
  industry: string | null;
  fiscalYearEnd: string | null;
  marketAsOf: string | null;
  slides: PresentationSlideViewModel[];
  enabledSlides: PresentationSlideViewModel[];
}

export function buildPresentationData(
  overview: CompanyOverview,
  valuation?: PresentationValuationData,
): PresentationData {
  return { overview, tearSheet: buildTearSheetData(overview), valuation };
}

export function buildPresentationDataFromCompany(data: CompanyData): PresentationData {
  const overview = buildCompanyOverview(data);
  return buildPresentationData(overview, buildPresentationValuationData(data));
}

export function buildDefaultPresentationViewModel(overview: CompanyOverview): PresentationViewModel {
  return buildPresentationViewModel(
    buildPresentationData(overview),
    defaultPresentationConfig(overview.profile.ticker),
  );
}

/**
 * Presentation configuration selects canonical Overview and Tear Sheet data.
 * It never derives a financial value: tables, metrics, scenarios, allocation,
 * share bases, and charts all arrive from existing analytical models.
 */
export function buildPresentationViewModel(
  data: PresentationData,
  inputConfig: PresentationConfig,
): PresentationViewModel {
  const overview = data.overview;
  const config = migratePresentationConfig(inputConfig, overview.profile.ticker);
  const context = buildValuationContext(data, config);
  const slides = config.slides.map((slide) => buildSlideViewModel(data, config, slide, context));
  const first = slides[0];
  return {
    config,
    ticker: overview.profile.ticker,
    companyName: overview.profile.name,
    exchange: overview.profile.exchange ?? null,
    industry: overview.profile.sicDescription ?? null,
    fiscalYearEnd: first?.profile.find(({ label }) => label === "Fiscal Year End")?.value ?? null,
    marketAsOf: overview.market.priceAsOf,
    slides,
    enabledSlides: slides.filter((slide) => slide.enabled),
  };
}

interface PresentationValuationContext {
  comps: PresentationCompsModel | null;
  historical: PresentationHistoricalModel | null;
}

function buildValuationContext(
  data: PresentationData,
  config: PresentationConfig,
): PresentationValuationContext {
  if (!data.valuation) return { comps: null, historical: null };
  const compsSlide = config.slides.find(
    (slide): slide is ComparableCompaniesSlideConfig => slide.type === "comparableCompanies",
  );
  const historicalSlide = config.slides.find(
    (slide): slide is HistoricalValuationSlideConfig => slide.type === "historicalValuation",
  );
  return {
    comps: buildPresentationCompsModel(
      data.valuation.compsTarget,
      data.valuation.compsPeers,
      compsSlide?.selectedMetrics ?? [
        "marketCap",
        "revenueGrowth",
        "ebitdaMargin",
        "enterpriseValueToRevenue",
        "enterpriseValueToEbitda",
        "priceToEarnings",
      ],
      data.valuation.compsFailures,
    ),
    historical: buildPresentationHistoricalModel(
      data.valuation.historical,
      historicalSlide?.metricId ?? "enterpriseValueToRevenue",
      historicalSlide?.valuationPeriod ?? "5Y",
    ),
  };
}

function resolvedPeriod(config: PresentationConfig, slide: PresentationSlideConfig): PresentationHistoricalPeriod {
  return "historicalPeriod" in slide && slide.historicalPeriod !== "inherit"
    ? slide.historicalPeriod
    : config.historicalPeriod;
}

function resolvedShareBasis(config: PresentationConfig, slide: PresentationSlideConfig) {
  return slide.type === "shareCount" && slide.shareBasis !== "inherit"
    ? slide.shareBasis
    : config.shareBasis;
}

function resolvedScenario(config: PresentationConfig, slide: PresentationSlideConfig) {
  return slide.type === "valuation" && slide.valuationScenario !== "inherit"
    ? slide.valuationScenario
    : config.valuationScenario;
}

function selectedCharts(slide: PresentationSlideConfig) {
  if (slide.type === "companyOverview") return slide.selectedCharts;
  if ("selectedChart" in slide) return [slide.selectedChart];
  return [];
}

function selectedFinancials(slide: PresentationSlideConfig): FinancialMetricId[] {
  if (slide.type === "financialPerformance") return slide.selectedMetrics;
  if (slide.type === "freeCashFlow") {
    return slide.selectedMetrics.filter((id): id is Exclude<FcfMetricId, "capex"> => id !== "capex");
  }
  return [];
}

function tearSheetConfigForSlide(
  deck: PresentationConfig,
  slide: PresentationSlideConfig,
  period = resolvedPeriod(deck, slide),
): TearSheetConfig {
  const base = defaultTearSheetConfig();
  return {
    ...base,
    historicalPeriod: period,
    shareBasis: resolvedShareBasis(deck, slide),
    valuationScenario: resolvedScenario(deck, slide),
    sourceDetail: deck.sourceDetail,
    selectedCharts: selectedCharts(slide),
    selectedMetrics: {
      financialSummary: selectedFinancials(slide),
      growth: [],
      profitability: slide.type === "profitability" ? slide.selectedMetrics : [],
      capitalStructure: [],
      valuation: slide.type === "valuation" ? slide.selectedMetrics : [],
    },
  };
}

function buildSlideViewModel(
  data: PresentationData,
  deck: PresentationConfig,
  slide: PresentationSlideConfig,
  valuationContext: PresentationValuationContext,
): PresentationSlideViewModel {
  const overview = data.overview;
  const tearModel = buildConfiguredTearSheetViewModel(
    data.tearSheet,
    tearSheetConfigForSlide(deck, slide),
  );
  let metrics: TearSheetValue[] = [];
  let table: PresentationTable | null = null;
  let comps: PresentationCompsModel | null = null;
  let historicalValuation: PresentationHistoricalModel | null = null;
  let sensitivity: PresentationSensitivityMatrix | null = null;
  let valuationSummary: PresentationValuationSummary | null = null;
  const warnings = [...tearModel.warnings];

  switch (slide.type) {
    case "title": break;
    case "companyOverview": {
      metrics = overviewMetrics(overview, slide);
      if (metrics.length < slide.selectedMetrics.length) {
        warnings.push(`${slide.selectedMetrics.length - metrics.length} selected overview metrics are unavailable for this issuer.`);
      }
      break;
    }
    case "financialPerformance":
      table = { ...tearModel.financial, rows: tearModel.financial.rows };
      break;
    case "profitability":
      metrics = tearModel.keyMetrics.find(({ id }) => id === "profitability")?.values ?? [];
      break;
    case "freeCashFlow":
      table = freeCashFlowTable(data, slide, tearModel);
      if (table.rows.length < slide.selectedMetrics.length) {
        warnings.push("One or more selected cash-flow metrics are unavailable for this issuer.");
      }
      break;
    case "capitalAllocation":
      table = capitalAllocationTable(data, deck, slide);
      if (table.rows.length < slide.selectedMetrics.length) {
        warnings.push("One or more selected capital-allocation metrics are unavailable for this issuer.");
      }
      break;
    case "shareCount":
      metrics = shareCountMetrics(overview, slide, tearModel);
      table = shareCountTable(data, deck, slide);
      if (metrics.length < slide.selectedMetrics.length) {
        warnings.push("One or more selected share-count metrics are unavailable for this issuer.");
      }
      break;
    case "valuation":
      metrics = tearModel.keyMetrics.find(({ id }) => id === "valuation")?.values ?? [];
      break;
    case "comparableCompanies":
      comps = data.valuation
        ? buildPresentationCompsModel(
            data.valuation.compsTarget,
            data.valuation.compsPeers,
            slide.selectedMetrics,
            data.valuation.compsFailures,
          )
        : null;
      warnings.push(...(comps?.warnings ?? ["Comparable-company presentation data is unavailable."]));
      break;
    case "historicalValuation":
      historicalValuation = buildPresentationHistoricalModel(
        data.valuation?.historical ?? null,
        slide.metricId,
        slide.valuationPeriod,
      );
      if (historicalValuation.warning) warnings.push(historicalValuation.warning);
      break;
    case "dcfSensitivity":
      sensitivity = data.valuation?.sensitivity.matrices[slide.scenarioId][slide.terminalMethod] ?? null;
      if (!sensitivity?.available) warnings.push(sensitivity?.reason ?? "DCF sensitivity is unavailable for this issuer.");
      break;
    case "valuationSummary":
      valuationSummary = buildPresentationValuationSummary({
        overview,
        methods: (slide as ValuationSummarySlideConfig).selectedMethods,
        comps: valuationContext.comps,
        historical: valuationContext.historical ?? buildPresentationHistoricalModel(null, "enterpriseValueToRevenue", "5Y"),
      });
      warnings.push(...valuationSummary.warnings);
      break;
  }

  const sourceDisclosure = deck.sourceDetail === "detailed"
    ? tearModel.sourceDisclosure.slice(0, 2)
    : tearModel.sourceDisclosure.slice(0, 1);

  return {
    id: slide.id,
    type: slide.type,
    enabled: slide.enabled,
    title: slide.title,
    config: slide,
    metrics,
    market: tearModel.market,
    profile: presentationProfile(tearModel),
    table,
    charts: tearModel.charts,
    dcf: tearModel.dcf,
    dcfStatus: tearModel.dcfStatus,
    dcfUpside: tearModel.dcfUpside,
    shareCounts: tearModel.shareCounts,
    sourceDisclosure,
    period: tearModel.period,
    warnings: [...new Set(warnings)],
    comps,
    historicalValuation,
    sensitivity,
    valuationSummary,
  };
}

function presentationProfile(model: TearSheetViewModel) {
  return [
    { label: "Industry", value: model.industry },
    { label: "Exchange", value: model.exchange },
    { label: "Fiscal Year End", value: model.fiscalYearEnd },
    ...model.profile,
  ].filter((item): item is { label: string; value: string } => Boolean(item.value));
}

function overviewMetrics(overview: CompanyOverview, slide: CompanyOverviewSlideConfig): TearSheetValue[] {
  const options: Record<CompanyOverviewSlideConfig["selectedMetrics"][number], TearSheetValue> = {
    price: { label: "Price", value: overview.market.price, format: "perShare" },
    marketCap: { label: "Market Cap", value: overview.market.marketCap, format: "currency" },
    enterpriseValue: { label: "Enterprise Value", value: overview.market.enterpriseValue, format: "currency" },
    revenue: { label: "Revenue", value: overview.financial.revenue, format: "currency" },
    revenueGrowth: { label: "Revenue Growth", value: overview.growth.revenueYoy, format: "percent" },
    operatingMargin: { label: "Operating Margin", value: overview.profitability.operatingMargin, format: "percent" },
    freeCashFlow: { label: "Free Cash Flow", value: overview.financial.freeCashFlow, format: "currency" },
    returnOnInvestedCapital: { label: "ROIC", value: overview.profitability.returnOnInvestedCapital, format: "percent" },
  };
  return slide.selectedMetrics.map((id) => options[id]).filter(({ value }) => value !== null && Number.isFinite(value));
}

function freeCashFlowTable(
  data: PresentationData,
  slide: FreeCashFlowSlideConfig,
  model: TearSheetViewModel,
): PresentationTable {
  const overview = data.overview;
  const periodKeys = model.financial.periodKeys;
  const visible = new Set(periodKeys);
  const periods = overview.history.periods.filter((period) => visible.has(period.key));
  const allocationByYear = new Map(overview.capitalAllocation.years.map((year) => [year.fiscalYear, year]));
  const existing = new Map<FcfMetricId, PresentationTableRow>(
    model.financial.rows.map((row) => [
      row.key === "fcfMargin" ? "freeCashFlowMargin" : row.key as FcfMetricId,
      row,
    ]),
  );
  existing.set("capex", {
    key: "capex",
    label: "Capital Expenditures",
    sourceKind: "item",
    format: "currency",
    values: periods.map((period) => allocationByYear.get(period.fiscalYear)?.uses.capex ?? null),
  });
  return {
    periodKeys,
    periodLabels: model.financial.periodLabels,
    rows: slide.selectedMetrics
      .map((id) => existing.get(id))
      .filter((row): row is PresentationTableRow => Boolean(row))
      .filter((row) => row.values.some((value) => value !== null)),
  };
}

function capitalAllocationTable(
  data: PresentationData,
  deck: PresentationConfig,
  slide: Extract<PresentationSlideConfig, { type: "capitalAllocation" }>,
): PresentationTable {
  const period = resolvedPeriod(deck, slide);
  const periods = data.overview.history.periods.slice(-period);
  const years = new Map(data.overview.capitalAllocation.years.map((year) => [year.fiscalYear, year]));
  const definitions: Record<CapitalAllocationMetricId, {
    label: string;
    format: TearSheetFormat;
    sourceKind: "item" | "metric" | null;
    key: string;
    read: (year: CompanyOverview["capitalAllocation"]["years"][number]) => number | null;
  }> = {
    capex: { label: "Capital Expenditures", format: "currency", sourceKind: "item", key: "capex", read: (year) => year.uses.capex },
    buybacks: { label: "Share Repurchases", format: "currency", sourceKind: "item", key: "buybacks", read: (year) => year.uses.buybacks },
    dividends: { label: "Dividends Paid", format: "currency", sourceKind: "item", key: "dividendsPaid", read: (year) => year.uses.dividends },
    acquisitions: { label: "Acquisitions", format: "currency", sourceKind: "item", key: "acquisitions", read: (year) => year.uses.acquisitions },
    debtIssued: { label: "Debt Issued", format: "currency", sourceKind: null, key: "debtIssued", read: (year) => year.uses.debtIssued },
    debtRepaid: { label: "Debt Repaid", format: "currency", sourceKind: null, key: "debtRepaid", read: (year) => year.uses.debtRepaid },
    capexToRevenue: { label: "CapEx / Revenue", format: "percent", sourceKind: "metric", key: "capexIntensity", read: (year) => year.capexToRevenue },
    buybackYield: { label: "Buyback Yield", format: "percent", sourceKind: null, key: "buybackYield", read: (year) => year.buybackYield },
    capitalReturnYield: { label: "Capital Return Yield", format: "percent", sourceKind: null, key: "capitalReturnYield", read: (year) => year.capitalReturnYield },
  };
  const rows = slide.selectedMetrics.map((id) => {
    const definition = definitions[id];
    return {
      key: definition.key,
      label: definition.label,
      format: definition.format,
      sourceKind: definition.sourceKind,
      values: periods.map((item) => {
        const year = years.get(item.fiscalYear);
        return year ? definition.read(year) : null;
      }),
    };
  }).filter((row) => row.values.some((value) => value !== null));
  return {
    periodKeys: periods.map(({ key }) => key),
    periodLabels: periods.map(({ fiscalYear }) => `FY${fiscalYear}`),
    rows,
  };
}

function shareCountMetrics(
  overview: CompanyOverview,
  slide: ShareCountSlideConfig,
  model: TearSheetViewModel,
): TearSheetValue[] {
  const change = (years: number) => model.shareCounts.changes.find((item) => item.years === years)?.change ?? null;
  const latestAllocation = overview.capitalAllocation.years.at(-1);
  const definitions: Record<ShareCountMetricId, TearSheetValue> = {
    dilutedShares: { label: "Diluted Weighted Average", value: model.shareCounts.latestDiluted, format: "shares" },
    change1y: { label: "1Y Change", value: change(1), format: "percent" },
    change3y: { label: "3Y Change", value: change(3), format: "percent" },
    change5y: { label: "5Y Change", value: change(5), format: "percent" },
    buybacks: { label: "Latest Buybacks", value: latestAllocation?.uses.buybacks ?? null, format: "currency" },
  };
  return slide.selectedMetrics.map((id) => definitions[id]).filter(({ value }) => value !== null && Number.isFinite(value));
}

function shareCountTable(
  data: PresentationData,
  deck: PresentationConfig,
  slide: ShareCountSlideConfig,
): PresentationTable {
  const period = resolvedPeriod(deck, slide);
  const periods = data.overview.history.periods.slice(-period);
  const basis = resolvedShareBasis(deck, slide);
  const values = basis === "asReported"
    ? data.overview.history.dilutedSharesReported.slice(-period)
    : data.overview.history.dilutedShares.slice(-period);
  return {
    periodKeys: periods.map(({ key }) => key),
    periodLabels: periods.map(({ fiscalYear }) => `FY${fiscalYear}`),
    rows: [{
      key: basis === "asReported" ? "sharesDiluted" : "dilutedShares",
      label: basis === "asReported" ? "Diluted Shares (As Filed)" : "Diluted Shares (Split Adjusted)",
      sourceKind: basis === "asReported" ? "item" : null,
      format: "shares",
      values,
    }],
  };
}

export function availableSlideHistoricalPeriods(
  data: PresentationData,
  deck: PresentationConfig,
  slide: PresentationSlideConfig,
): PresentationHistoricalPeriod[] {
  if (!("historicalPeriod" in slide)) return [];
  return availableHistoricalPeriods(data.tearSheet, tearSheetConfigForSlide(deck, slide));
}

export function availablePresentationHistoricalPeriods(
  data: PresentationData,
  deck: PresentationConfig,
): PresentationHistoricalPeriod[] {
  const historical = deck.slides.filter((slide) => slide.enabled && "historicalPeriod" in slide);
  if (!historical.length) return [3, 5, 10];
  const supported = historical.map((slide) => availableSlideHistoricalPeriods(data, deck, slide));
  return ([3, 5, 10] as const).filter((period) => supported.every((periods) => periods.includes(period)));
}
