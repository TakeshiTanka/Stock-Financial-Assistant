import {
  CAPITAL_USE_LABELS,
  CAPITAL_USES,
  SHARE_MEASURE_LABELS,
  SHARE_MEASURES,
} from "@/lib/capital-allocation";
import { calculateImpliedValuation, computeAllPeerStatistics } from "@/lib/comps/analysis";
import { buildComparableCompanyFromData } from "@/lib/comps/company";
import { loadComparablePeers } from "@/lib/comps/load";
import {
  COMPS_METRICS,
  DEFAULT_COMPS_METRICS,
  IMPLIED_VALUATION_METRICS,
  type ComparableCompany,
  type CompsMetricId,
  type CompsValueState,
  type ImpliedValuationMetric,
  type ImpliedValuationResult,
  type PeerLoadFailure,
  type PeerStatistics,
} from "@/lib/comps/types";
import type { CompanyData } from "@/lib/company-data";
import { formatFiscalYearEnd } from "@/lib/format";
import { computeHistoricalStatistics } from "@/lib/historical-valuation/engine";
import { buildHistoricalValuationFromData } from "@/lib/historical-valuation/company";
import {
  HISTORICAL_METRIC_DEFINITION_BY_ID,
  type HistoricalValuationData,
  type HistoricalValuationMetricId,
  type HistoricalValuationStatistics,
} from "@/lib/historical-valuation/types";
import { METRICS, computeMetricSeries, shareBasisOf, type MetricDef } from "@/lib/metrics";
import { buildCompanyOverview, type CompanyOverview } from "@/lib/overview";
import {
  buildQuarterlyCompanyFinancials,
  type QuarterlyCompanyFinancials,
  type QuarterlySeriesFormat,
} from "@/lib/quarterly";
import { conceptsFor, type ConceptDef } from "@/lib/sec/concepts";
import { runDcf } from "@/lib/valuation/dcf";
import { buildAnchor, buildHistory, deriveDefaults } from "@/lib/valuation/inputs";
import { buildScenarios, SCENARIO_ORDER } from "@/lib/valuation/scenarios";
import { buildDcfSensitivityMatrix, type DcfSensitivityMatrix } from "@/lib/valuation/sensitivity";
import type {
  DcfAnchor,
  DcfAssumptions,
  DcfOutcome,
  HistoricalYear,
  ScenarioId,
} from "@/lib/valuation/types";
import type { FactValue, LineItemKey, Statement } from "@/lib/types";

export const WORKBOOK_EXPORT_VERSION = 1 as const;

export type WorkbookValueStatus =
  | "direct"
  | "derived"
  | "calculated"
  | "knownZero"
  | "missing"
  | "notMeaningful"
  | "notApplicable";

export type WorkbookNumberFormat =
  | "currency"
  | "percent"
  | "multiple"
  | "perShare"
  | "shares"
  | "number";

export interface WorkbookValue {
  value: number | null;
  status: WorkbookValueStatus;
  note?: string;
}

export interface WorkbookPeriod {
  key: string;
  label: string;
  end: string;
}

export interface WorkbookSeriesRow {
  id: string;
  label: string;
  format: WorkbookNumberFormat;
  values: WorkbookValue[];
}

export interface WorkbookFinancialSection {
  id: Statement | "growth" | "margins";
  label: string;
  rows: WorkbookSeriesRow[];
}

export interface WorkbookTimeSeries {
  periods: WorkbookPeriod[];
  sections: WorkbookFinancialSection[];
}

export interface WorkbookSummaryRow {
  id: string;
  label: string;
  format: WorkbookNumberFormat | "text" | "date";
  value: number | string | null;
  status: WorkbookValueStatus;
  note?: string;
}

export interface WorkbookSummarySection {
  id: string;
  label: string;
  rows: WorkbookSummaryRow[];
}

export interface WorkbookRatioGroup {
  label: string;
  rows: WorkbookSeriesRow[];
}

export interface WorkbookSource {
  metric: string;
  period: string;
  status: WorkbookValueStatus;
  form: string | null;
  filed: string | null;
  accession: string | null;
  concept: string | null;
  sourceType: "SEC filing" | "Market data";
  resolution: string;
  url: string | null;
}

export interface WorkbookComps {
  target: ComparableCompany;
  peers: ComparableCompany[];
  failures: PeerLoadFailure[];
  metricIds: CompsMetricId[];
  statistics: Record<CompsMetricId, PeerStatistics>;
  impliedValuations: ImpliedValuationResult[];
}

export interface WorkbookHistoricalValuation {
  data: HistoricalValuationData;
  statistics: Partial<Record<HistoricalValuationMetricId, HistoricalValuationStatistics>>;
}

export interface WorkbookDcfScenario {
  id: ScenarioId;
  label: string;
  assumptions: DcfAssumptions;
  outcome: DcfOutcome;
}

export interface WorkbookDcf {
  anchor: DcfAnchor;
  history: HistoricalYear[];
  fallbackDrivers: string[];
  scenarios: WorkbookDcfScenario[];
}

export interface WorkbookSensitivity {
  perpetuityGrowth: DcfSensitivityMatrix;
  exitMultiple: DcfSensitivityMatrix;
}

export interface WorkbookExportModel {
  version: typeof WORKBOOK_EXPORT_VERSION;
  generatedAt: string;
  metadata: {
    ticker: string;
    companyName: string;
    exchange: string | null;
    industry: string | null;
    fiscalYearEnd: string | null;
    latestFiscalPeriod: string | null;
    marketPriceAsOf: string | null;
    marketPriceSource: string | null;
    units: "USD millions, except per-share values, percentages, and multiples";
  };
  summary: WorkbookSummarySection[];
  annualFinancials: WorkbookTimeSeries;
  quarterlyFinancials: WorkbookTimeSeries | null;
  ratios: { periods: WorkbookPeriod[]; groups: WorkbookRatioGroup[] };
  capitalAllocation: CompanyOverview["capitalAllocation"];
  shareCounts: CompanyOverview["shareCounts"];
  comps: WorkbookComps | null;
  historicalValuation: WorkbookHistoricalValuation | null;
  dcf: WorkbookDcf | null;
  sensitivity: WorkbookSensitivity | null;
  dcfStatus: string;
  sources: WorkbookSource[];
}

export interface WorkbookExportOptions {
  generatedAt?: Date;
  peers?: readonly string[];
  includeQuarterly?: boolean;
  includeHistoricalValuation?: boolean;
  includeSources?: boolean;
}

function valueStatus(value: number | null, fact?: FactValue | null): WorkbookValueStatus {
  if (value === null || !Number.isFinite(value)) return "missing";
  if (fact?.derived) return "derived";
  if (value === 0) return "knownZero";
  return "direct";
}

function calculated(value: number | null, note?: string): WorkbookValue {
  return {
    value: value !== null && Number.isFinite(value) ? value : null,
    status: value === null || !Number.isFinite(value) ? "missing" : value === 0 ? "knownZero" : "calculated",
    note,
  };
}

function conceptFormat(concept: ConceptDef): WorkbookNumberFormat {
  if (concept.unit === "USD/shares") return "perShare";
  if (concept.unit === "shares") return "shares";
  return "currency";
}

function metricFormat(metric: MetricDef): WorkbookNumberFormat {
  if (metric.format === "ratio") return "number";
  return metric.format;
}

function quarterlyFormat(format: QuarterlySeriesFormat): WorkbookNumberFormat {
  return format;
}

function factNote(fact: FactValue | null | undefined): string | undefined {
  if (!fact?.derivation) return undefined;
  return `${fact.derivation.formula}: ${fact.derivation.inputs.map((input) => `${input.label} (${input.period})`).join("; ")}`;
}

function annualModel(data: CompanyData): WorkbookTimeSeries {
  const periods = data.financials.annual.slice(-10);
  const modelPeriods = periods.map((period) => ({
    key: period.key,
    label: `FY${period.fiscalYear}`,
    end: period.end,
  }));
  const sections = (["income", "balance", "cashflow"] as const).map((statement) => {
    const rows = conceptsFor(statement)
      .map((concept): WorkbookSeriesRow => ({
        id: concept.key,
        label: concept.label,
        format: conceptFormat(concept),
        values: periods.map((period) => {
          const fact = data.financials.facts[concept.key]?.[period.key] ?? null;
          return {
            value: fact?.value ?? null,
            status: valueStatus(fact?.value ?? null, fact),
            note: factNote(fact),
          };
        }),
      }))
      .filter((row) => row.values.some((point) => point.value !== null));
    return {
      id: statement,
      label: statement === "income" ? "Income Statement" : statement === "balance" ? "Balance Sheet" : "Cash Flow Statement",
      rows,
    };
  });
  return { periods: modelPeriods, sections };
}

function quarterlyModel(model: QuarterlyCompanyFinancials): WorkbookTimeSeries | null {
  if (!model.quarters.length) return null;
  const periods = model.quarters.map((period) => ({ key: period.key, label: period.label, end: period.end }));
  const rowsFor = (ids: readonly string[]) => ids
    .map((id) => model.series[id as keyof QuarterlyCompanyFinancials["series"]])
    .filter((series) => series.values.some((point) => point.value !== null))
    .map((series): WorkbookSeriesRow => ({
      id: series.id,
      label: series.label,
      format: quarterlyFormat(series.format),
      values: series.values.map((point) => ({
        value: point.value,
        status: point.status,
        note: factNote(point.fact),
      })),
    }));
  return {
    periods,
    sections: ([
      { id: "income", label: "Income Statement, Growth & Margins", rows: rowsFor(model.sections.incomeStatement) },
      { id: "balance", label: "Balance Sheet", rows: rowsFor(model.sections.balanceSheet) },
      { id: "cashflow", label: "Cash Flow & Margins", rows: rowsFor(model.sections.cashFlow) },
    ] satisfies WorkbookFinancialSection[]).filter((section) => section.rows.length),
  };
}

function ratioModel(data: CompanyData): WorkbookExportModel["ratios"] {
  const periods = data.financials.annual.slice(-10);
  const periodKeys = data.financials.annual.map((period) => period.key);
  const offset = periodKeys.length - periods.length;
  const basis = shareBasisOf(data.financials, data.prices?.splits ?? null);
  const groups = [...new Set(METRICS.map((metric) => metric.group))].map((group) => ({
    label: group,
    rows: METRICS.filter((metric) => metric.group === group).map((metric): WorkbookSeriesRow => ({
      id: metric.key,
      label: metric.label,
      format: metricFormat(metric),
      values: computeMetricSeries(metric, data.financials.facts, periodKeys, basis)
        .slice(offset)
        .map((value) => calculated(value, metric.description)),
    })),
  }));
  return {
    periods: periods.map((period) => ({ key: period.key, label: `FY${period.fiscalYear}`, end: period.end })),
    groups,
  };
}

function summaryModel(overview: CompanyOverview): WorkbookSummarySection[] {
  const allocation = overview.capitalAllocation.years.at(-1) ?? null;
  const shareChange5y = overview.shareCounts.changes.find((change) => change.years === 5)?.change ?? null;
  const dcfScenarios = new Map(overview.valuation.dcf?.scenarios.map((scenario) => [scenario.id, scenario.impliedSharePrice]));
  const row = (
    id: string,
    label: string,
    format: WorkbookSummaryRow["format"],
    value: WorkbookSummaryRow["value"],
    note?: string,
  ): WorkbookSummaryRow => ({
    id,
    label,
    format,
    value,
    status: typeof value === "number"
      ? value === 0 ? "knownZero" : "calculated"
      : value === null ? "missing" : "direct",
    note,
  });
  return [
    {
      id: "company",
      label: "Company",
      rows: [
        row("ticker", "Ticker", "text", overview.profile.ticker),
        row("companyName", "Company Name", "text", overview.profile.name),
        row("exchange", "Exchange", "text", overview.profile.exchange ?? null),
        row("industry", "Industry", "text", overview.profile.sicDescription ?? null),
        row("fiscalYearEnd", "Fiscal Year End", "text", formatFiscalYearEnd(overview.profile.fiscalYearEnd)),
      ],
    },
    {
      id: "market",
      label: "Market",
      rows: [
        row("price", "Price", "perShare", overview.market.price),
        row("marketCap", "Market Capitalization", "currency", overview.market.marketCap),
        row("enterpriseValue", "Enterprise Value", "currency", overview.market.enterpriseValue, overview.market.enterpriseValueStatus ?? undefined),
        row("oneYearReturn", "1Y Return", "percent", overview.market.change1y),
        row("priceAsOf", "Price As Of", "date", overview.market.priceAsOf),
      ],
    },
    {
      id: "financialProfile",
      label: "Financial Profile",
      rows: [
        row("revenue", "Revenue", "currency", overview.financial.revenue),
        row("revenueGrowth", "Revenue Growth", "percent", overview.growth.revenueYoy),
        row("operatingIncome", overview.financial.operatingEarningsLabel, "currency", overview.financial.operatingEarnings),
        row("operatingMargin", "Operating Margin", "percent", overview.profitability.operatingMargin),
        row("netIncome", "Net Income", "currency", overview.financial.netIncome),
        row("freeCashFlow", "Free Cash Flow", "currency", overview.financial.freeCashFlow),
        row("freeCashFlowMargin", "FCF Margin", "percent", overview.profitability.freeCashFlowMargin),
        row("roic", "ROIC", "percent", overview.profitability.returnOnInvestedCapital),
      ],
    },
    {
      id: "capitalStructure",
      label: "Capital Structure",
      rows: [
        row("cash", "Cash & Short-Term Investments", "currency", overview.financial.cashAndInvestments),
        row("debt", "Debt", "currency", overview.financial.debt),
        row("netDebt", "Net Debt / (Net Cash)", "currency", overview.financial.netDebt, overview.financial.netDebtStatus ?? undefined),
      ],
    },
    {
      id: "valuation",
      label: "Valuation",
      rows: [
        row("pe", "P / E", "multiple", overview.valuation.priceToEarnings),
        row("evRevenue", "EV / Revenue", "multiple", overview.valuation.enterpriseValueToRevenue),
        row("evEbitda", "EV / EBITDA", "multiple", overview.valuation.enterpriseValueToEbitda),
        row("pFcf", "P / FCF", "multiple", overview.valuation.priceToFreeCashFlow),
        row("fcfYield", "FCF Yield", "percent", overview.valuation.freeCashFlowYield),
        row("dcfBear", "DCF Bear", "perShare", dcfScenarios.get("bear") ?? null),
        row("dcfBase", "DCF Base", "perShare", dcfScenarios.get("base") ?? null),
        row("dcfBull", "DCF Bull", "perShare", dcfScenarios.get("bull") ?? null),
      ],
    },
    {
      id: "capitalAllocation",
      label: "Capital Allocation",
      rows: [
        row("capex", "Capital Expenditures", "currency", allocation?.uses.capex ?? null),
        row("buybacks", "Share Repurchases", "currency", allocation?.uses.buybacks ?? null),
        row("dividends", "Dividends", "currency", allocation?.uses.dividends ?? null),
        row("shareCountChange5y", "Diluted Share Count Change (5Y)", "percent", shareChange5y),
      ],
    },
  ];
}

function sourceFromFact(metric: string, period: string, fact: FactValue): WorkbookSource {
  const resolution = fact.derivation
    ? `${fact.derivation.formula}; ${fact.derivation.inputs.map((input) => `${input.label}: ${input.period}`).join("; ")}`
    : fact.derived ? "Derived by canonical normalization" : "Direct filing fact";
  return {
    metric,
    period,
    status: fact.derived ? "derived" : fact.value === 0 ? "knownZero" : "direct",
    form: fact.form ?? null,
    filed: fact.filed ?? null,
    accession: fact.accession ?? null,
    concept: fact.tag,
    sourceType: "SEC filing",
    resolution,
    url: fact.accession
      ? `https://www.sec.gov/Archives/edgar/data/${fact.accession.split("-")[0].replace(/^0+/, "")}/${fact.accession.replaceAll("-", "")}/`
      : null,
  };
}

function sourceModel(data: CompanyData, overview: CompanyOverview): WorkbookSource[] {
  const sources: WorkbookSource[] = [];
  for (const statement of ["income", "balance", "cashflow"] as const) {
    for (const concept of conceptsFor(statement)) {
      for (const period of data.financials.annual.slice(-5)) {
        const fact = data.financials.facts[concept.key]?.[period.key];
        if (fact) sources.push(sourceFromFact(concept.label, `FY${period.fiscalYear}`, fact));
      }
    }
  }
  for (const concept of conceptsFor("income").concat(conceptsFor("cashflow"))) {
    for (const period of data.financials.quarterly.slice(-12)) {
      const fact = data.financials.facts[concept.key]?.[`Q:${period.key}`];
      if (fact?.derived) sources.push(sourceFromFact(concept.label, period.key, fact));
    }
  }
  if (overview.market.price !== null) {
    sources.push({
      metric: "Market Price",
      period: overview.market.priceAsOf ?? "Latest",
      status: "direct",
      form: null,
      filed: null,
      accession: null,
      concept: null,
      sourceType: "Market data",
      resolution: overview.market.priceSource ?? "Supplementary market-data provider",
      url: null,
    });
  }
  return sources;
}

async function compsModel(data: CompanyData, peers: readonly string[]): Promise<WorkbookComps | null> {
  if (!peers.length) return null;
  const target = buildComparableCompanyFromData(data);
  const loaded = await loadComparablePeers(peers);
  const statistics = computeAllPeerStatistics(loaded.peers);
  const impliedValuations = (IMPLIED_VALUATION_METRICS as ImpliedValuationMetric[]).map((metricId) =>
    calculateImpliedValuation({
      target,
      peers: loaded.peers,
      metricId,
      source: { type: "statistic", statistic: "median" },
      statistics: statistics[metricId],
    }),
  );
  return {
    target,
    peers: loaded.peers,
    failures: loaded.failures,
    metricIds: [...DEFAULT_COMPS_METRICS],
    statistics,
    impliedValuations,
  };
}

function historicalModel(data: CompanyData): WorkbookHistoricalValuation | null {
  const history = buildHistoricalValuationFromData(data);
  if (!history.observations.length || !history.availableMetrics.length) return null;
  const statistics = Object.fromEntries(
    history.availableMetrics.map((metricId) => [
      metricId,
      computeHistoricalStatistics(history.observations, metricId, "5Y"),
    ]),
  ) as Partial<Record<HistoricalValuationMetricId, HistoricalValuationStatistics>>;
  return { data: history, statistics };
}

function dcfModel(data: CompanyData): {
  dcf: WorkbookDcf | null;
  sensitivity: WorkbookSensitivity | null;
  status: string;
} {
  const anchor = buildAnchor(data);
  if (anchor.classification.dcfApplicability !== "appropriate") {
    return {
      dcf: null,
      sensitivity: null,
      status: `Withheld for ${anchor.classification.label.toLowerCase()}: standard unlevered DCF is ${anchor.classification.dcfApplicability}.`,
    };
  }
  const history = buildHistory(data.financials, 5);
  const { assumptions: drivers, fallbacks } = deriveDefaults(history);
  const scenarios = buildScenarios(drivers);
  const exportedScenarios = SCENARIO_ORDER.map((id): WorkbookDcfScenario => ({
    id,
    label: scenarios[id].label,
    assumptions: scenarios[id].assumptions,
    outcome: runDcf(anchor, scenarios[id].assumptions),
  }));
  const base = scenarios.base.assumptions;
  const perpetuityGrowth = buildDcfSensitivityMatrix(anchor, base, { scenarioId: "base", size: 5 });
  const exitAssumptions: DcfAssumptions = {
    ...base,
    years: base.years.map((year) => ({ ...year })),
    terminalMethod: "exitMultiple",
  };
  const exitMultiple = buildDcfSensitivityMatrix(anchor, exitAssumptions, { scenarioId: "base", size: 5 });
  return {
    dcf: { anchor, history, fallbackDrivers: fallbacks, scenarios: exportedScenarios },
    sensitivity: { perpetuityGrowth, exitMultiple },
    status: "Canonical five-year unlevered DCF with independently evaluated Bear, Base, and Bull scenarios.",
  };
}

export async function buildWorkbookExportModel(
  data: CompanyData,
  options: WorkbookExportOptions = {},
): Promise<WorkbookExportModel> {
  const overview = buildCompanyOverview(data);
  const quarterly = options.includeQuarterly === false
    ? null
    : quarterlyModel(buildQuarterlyCompanyFinancials(data.financials, data.prices?.splits ?? null, { limit: 12 }));
  const dcf = dcfModel(data);
  return {
    version: WORKBOOK_EXPORT_VERSION,
    generatedAt: (options.generatedAt ?? new Date()).toISOString(),
    metadata: {
      ticker: overview.profile.ticker,
      companyName: overview.profile.name,
      exchange: overview.profile.exchange ?? null,
      industry: overview.profile.sicDescription ?? null,
      fiscalYearEnd: formatFiscalYearEnd(overview.profile.fiscalYearEnd),
      latestFiscalPeriod: overview.latestPeriod?.key ?? null,
      marketPriceAsOf: overview.market.priceAsOf,
      marketPriceSource: overview.market.priceSource,
      units: "USD millions, except per-share values, percentages, and multiples",
    },
    summary: summaryModel(overview),
    annualFinancials: annualModel(data),
    quarterlyFinancials: quarterly,
    ratios: ratioModel(data),
    capitalAllocation: overview.capitalAllocation,
    shareCounts: overview.shareCounts,
    comps: await compsModel(data, options.peers ?? []),
    historicalValuation: options.includeHistoricalValuation === false ? null : historicalModel(data),
    dcf: dcf.dcf,
    sensitivity: dcf.sensitivity,
    dcfStatus: dcf.status,
    sources: options.includeSources === false ? [] : sourceModel(data, overview),
  };
}

export function workbookFilename(ticker: string, date = new Date()): string {
  const symbol = ticker.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9.-]{0,11}$/.test(symbol)) throw new Error("Invalid ticker for workbook filename.");
  return `${symbol}_Financial_Analysis_${date.toISOString().slice(0, 10)}.xlsx`;
}

export function workbookValueFromCompsState(state: CompsValueState): WorkbookValue {
  if (state.status === "valid") return calculated(state.value);
  return { value: null, status: state.status, note: state.reason };
}

export function historicalMetricLabel(metricId: HistoricalValuationMetricId): string {
  const definition = HISTORICAL_METRIC_DEFINITION_BY_ID.get(metricId);
  return COMPS_METRICS.find((metric) => metric.id === metricId)?.shortLabel ?? definition?.formula ?? metricId;
}

export function capitalUseRows(): Array<{ id: string; label: string }> {
  return CAPITAL_USES.map((id) => ({ id, label: CAPITAL_USE_LABELS[id] }));
}

export function shareMeasureRows(): Array<{ id: LineItemKey; label: string }> {
  return SHARE_MEASURES.map((id) => ({ id, label: SHARE_MEASURE_LABELS[id] }));
}
