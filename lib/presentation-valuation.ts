import {
  calculateImpliedValuation,
  computeAllPeerStatistics,
  mixedPeerGroupWarning,
} from "@/lib/comps/analysis";
import { buildComparableCompanyFromData } from "@/lib/comps/company";
import {
  COMPS_METRIC_BY_ID,
  type ComparableCompany,
  type CompsMetricDefinition,
  type CompsMetricId,
  type CompsValueState,
  type ImpliedValuationMetric,
  type PeerLoadFailure,
  type PeerStatistics,
} from "@/lib/comps/types";
import type { CompanyData } from "@/lib/company-data";
import {
  buildHistoricalValuationFromData,
  buildHistoricalValuationViewModel,
} from "@/lib/historical-valuation/company";
import {
  computeHistoricalSeriesStatistics,
  observationsForPeriod,
} from "@/lib/historical-valuation/engine";
import {
  HISTORICAL_VALUATION_METRIC_IDS,
  type HistoricalValuationMetricId,
  type HistoricalValuationPeriod,
  type HistoricalValuationStatistics,
  type HistoricalValuationViewModel,
} from "@/lib/historical-valuation/types";
import type { CompanyOverview } from "@/lib/overview";
import type {
  PresentationCompsMetricId,
  PresentationValuationSummaryMethod,
} from "@/lib/presentation-config";
import { buildHistory, buildAnchor, deriveDefaults } from "@/lib/valuation/inputs";
import { buildScenarios, SCENARIO_ORDER } from "@/lib/valuation/scenarios";
import {
  buildDcfSensitivityMatrix,
  type DcfSensitivityMatrix,
  type SensitivityCellState,
} from "@/lib/valuation/sensitivity";
import type { TerminalMethod } from "@/lib/valuation/terminal";
import type { DcfAssumptions, ScenarioId } from "@/lib/valuation/types";

export const PRESENTATION_MAX_COMPS_PEERS = 6;
export const PRESENTATION_MAX_COMPS_METRICS = 7;
export const PRESENTATION_SENSITIVITY_SIZE = 5;

export interface PresentationSensitivityCell {
  state: SensitivityCellState;
  value: number | null;
  upside: number | null;
  isCenter: boolean;
}

export interface PresentationSensitivityMatrix {
  available: boolean;
  scenarioId: ScenarioId;
  terminalMethod: TerminalMethod;
  rowLabels: number[];
  columnLabels: number[];
  rows: PresentationSensitivityCell[][];
  centerPrice: number | null;
  reason: string | null;
}

export interface PresentationSensitivityData {
  matrices: Record<ScenarioId, Record<TerminalMethod, PresentationSensitivityMatrix>>;
}

export interface PresentationValuationData {
  compsTarget: ComparableCompany;
  compsPeers: ComparableCompany[];
  compsFailures: PeerLoadFailure[];
  historical: HistoricalValuationViewModel | null;
  sensitivity: PresentationSensitivityData;
}

export interface PresentationCompsStatisticRow {
  id: "low" | "percentile25" | "median" | "percentile75" | "high";
  label: string;
  values: Partial<Record<CompsMetricId, CompsValueState>>;
}

export interface PresentationImpliedRange {
  metricId: ImpliedValuationMetric;
  metricLabel: string;
  low: number;
  central: number;
  high: number;
  upside: number | null;
}

export interface PresentationCompsModel {
  available: boolean;
  metrics: CompsMetricDefinition[];
  target: ComparableCompany;
  peers: ComparableCompany[];
  totalPeerCount: number;
  hiddenPeerCount: number;
  statistics: PresentationCompsStatisticRow[];
  impliedRange: PresentationImpliedRange | null;
  warnings: string[];
}

export interface PresentationHistoricalModel {
  available: boolean;
  metricId: HistoricalValuationMetricId | null;
  label: string;
  format: "multiple" | "percent";
  period: HistoricalValuationPeriod;
  categories: string[];
  values: Array<number | null>;
  statistics: HistoricalValuationStatistics | null;
  positionLabel: string;
  warning: string | null;
}

export interface PresentationValuationRange {
  id: "dcf" | "comps";
  label: string;
  low: number;
  central: number;
  high: number;
  lowPosition: number;
  centralPosition: number;
  highPosition: number;
}

export interface PresentationValuationSummary {
  currentPrice: number | null;
  currentPricePosition: number | null;
  ranges: PresentationValuationRange[];
  historical: PresentationHistoricalModel | null;
  scaleLow: number | null;
  scaleHigh: number | null;
  warnings: string[];
}

function compactSensitivity(matrix: DcfSensitivityMatrix): PresentationSensitivityMatrix {
  if (!matrix.available) {
    return {
      available: false,
      scenarioId: matrix.scenarioId,
      terminalMethod: matrix.terminalMethod,
      rowLabels: [],
      columnLabels: [],
      rows: [],
      centerPrice: null,
      reason: matrix.reason,
    };
  }
  return {
    available: true,
    scenarioId: matrix.scenarioId,
    terminalMethod: matrix.terminalMethod,
    rowLabels: matrix.wacc.values,
    columnLabels: matrix.terminal.values,
    rows: matrix.rows.map((row) => row.map((cell) => ({
      state: cell.state,
      value: cell.detail?.impliedSharePrice ?? null,
      upside: cell.detail?.upside ?? null,
      isCenter: cell.isCenter,
    }))),
    centerPrice: matrix.center.detail?.impliedSharePrice ?? null,
    reason: null,
  };
}

function withTerminalMethod(assumptions: DcfAssumptions, terminalMethod: TerminalMethod): DcfAssumptions {
  return {
    ...assumptions,
    years: assumptions.years.map((year) => ({ ...year })),
    terminalMethod,
  };
}

function buildPresentationSensitivity(data: CompanyData): PresentationSensitivityData {
  const anchor = buildAnchor(data);
  const history = buildHistory(data.financials, 5);
  const { assumptions: drivers } = deriveDefaults(history);
  const scenarios = buildScenarios(drivers);
  const entries = SCENARIO_ORDER.map((scenarioId) => {
    const assumptions = scenarios[scenarioId].assumptions;
    const methods = Object.fromEntries(
      (["perpetuityGrowth", "exitMultiple"] as const).map((terminalMethod) => [
        terminalMethod,
        compactSensitivity(buildDcfSensitivityMatrix(
          anchor,
          withTerminalMethod(assumptions, terminalMethod),
          { scenarioId, size: PRESENTATION_SENSITIVITY_SIZE },
        )),
      ]),
    ) as Record<TerminalMethod, PresentationSensitivityMatrix>;
    return [scenarioId, methods] as const;
  });
  return { matrices: Object.fromEntries(entries) as PresentationSensitivityData["matrices"] };
}

export function buildPresentationValuationData(data: CompanyData): PresentationValuationData {
  const historical = buildHistoricalValuationFromData(data);
  return {
    compsTarget: buildComparableCompanyFromData(data),
    compsPeers: [],
    compsFailures: [],
    historical: historical.observations.length && historical.availableMetrics.length
      ? buildHistoricalValuationViewModel(historical)
      : null,
    sensitivity: buildPresentationSensitivity(data),
  };
}

function missingState(reason: string): CompsValueState {
  return { status: "missing", reason };
}

function statisticState(statistic: PeerStatistics, key: keyof PeerStatistics): CompsValueState {
  const value = statistic[key];
  return typeof value === "number" && Number.isFinite(value)
    ? { status: "valid", value }
    : missingState("Insufficient valid peer observations.");
}

const IMPLIED_PRIORITY: readonly ImpliedValuationMetric[] = [
  "enterpriseValueToEbitda",
  "enterpriseValueToRevenue",
  "priceToEarnings",
  "priceToFreeCashFlow",
  "enterpriseValueToEbit",
];

function impliedRange(
  target: ComparableCompany,
  peers: readonly ComparableCompany[],
  statistics: Record<CompsMetricId, PeerStatistics>,
): PresentationImpliedRange | null {
  for (const metricId of IMPLIED_PRIORITY) {
    const results = (["low", "median", "high"] as const).map((statistic) =>
      calculateImpliedValuation({
        target,
        peers,
        metricId,
        source: { type: "statistic", statistic },
        statistics: statistics[metricId],
      }),
    );
    if (results.every((result) => result.status === "valid" && result.impliedSharePrice !== null)) {
      const [low, central, high] = results.map((result) => result.impliedSharePrice!) as [number, number, number];
      const definition = COMPS_METRIC_BY_ID.get(metricId)!;
      return {
        metricId,
        metricLabel: definition.shortLabel,
        low: Math.min(low, central, high),
        central,
        high: Math.max(low, central, high),
        upside: results[1].upsideDownside,
      };
    }
  }
  return null;
}

export function buildPresentationCompsModel(
  target: ComparableCompany,
  peers: readonly ComparableCompany[],
  selectedMetrics: readonly PresentationCompsMetricId[],
  failures: readonly PeerLoadFailure[] = [],
): PresentationCompsModel {
  const validMetrics = selectedMetrics
    .slice(0, PRESENTATION_MAX_COMPS_METRICS)
    .flatMap((metricId) => {
      const definition = COMPS_METRIC_BY_ID.get(metricId);
      return definition ? [definition] : [];
    });
  const allPeers = peers.slice(0, 10);
  const displayedPeers = allPeers.slice(0, PRESENTATION_MAX_COMPS_PEERS);
  const statistics = computeAllPeerStatistics(allPeers);
  const statisticRows: Array<{
    id: PresentationCompsStatisticRow["id"];
    label: string;
    key: keyof PeerStatistics;
  }> = [
    { id: "low", label: "Peer Low", key: "low" },
    { id: "percentile25", label: "Peer 25th", key: "percentile25" },
    { id: "median", label: "Peer Median", key: "median" },
    { id: "percentile75", label: "Peer 75th", key: "percentile75" },
    { id: "high", label: "Peer High", key: "high" },
  ];
  const warnings = failures.map((failure) => `${failure.ticker}: ${failure.reason}`);
  const mixed = mixedPeerGroupWarning(target, allPeers);
  if (mixed) warnings.push(mixed);
  if (allPeers.length > displayedPeers.length) {
    warnings.push(`${allPeers.length - displayedPeers.length} peers are included in statistics but omitted from the slide to preserve readability.`);
  }
  if (!allPeers.length) warnings.push("Comparable Companies requires an explicitly selected peer group.");

  return {
    available: allPeers.length > 0 && validMetrics.length > 0,
    metrics: validMetrics,
    target,
    peers: displayedPeers,
    totalPeerCount: allPeers.length,
    hiddenPeerCount: allPeers.length - displayedPeers.length,
    statistics: statisticRows.map(({ id, label, key }) => ({
      id,
      label,
      values: Object.fromEntries(validMetrics.map((metric) => [
        metric.id,
        statisticState(statistics[metric.id], key),
      ])) as Partial<Record<CompsMetricId, CompsValueState>>,
    })),
    impliedRange: impliedRange(target, allPeers, statistics),
    warnings,
  };
}

function historicalMetricLabel(metricId: HistoricalValuationMetricId): string {
  return COMPS_METRIC_BY_ID.get(metricId)?.shortLabel ?? metricId;
}

function historicalMetricFormat(metricId: HistoricalValuationMetricId): "multiple" | "percent" {
  return metricId === "freeCashFlowYield" ? "percent" : "multiple";
}

export function buildPresentationHistoricalModel(
  historical: HistoricalValuationViewModel | null,
  requestedMetric: HistoricalValuationMetricId,
  period: HistoricalValuationPeriod,
): PresentationHistoricalModel {
  if (!historical?.series.length || !historical.availableMetrics.length) {
    return {
      available: false,
      metricId: null,
      label: "Historical valuation",
      format: "multiple",
      period,
      categories: [],
      values: [],
      statistics: null,
      positionLabel: "Unavailable",
      warning: "Point-in-time historical valuation is unavailable for this issuer.",
    };
  }
  const metricId = historical.availableMetrics.includes(requestedMetric)
    ? requestedMetric
    : historical.availableMetrics[0];
  const index = HISTORICAL_VALUATION_METRIC_IDS.indexOf(metricId);
  const series = observationsForPeriod(historical.series, period);
  const statistics = computeHistoricalSeriesStatistics(historical.series, metricId, period);
  const premium = statistics.premiumDiscount;
  const positionLabel = !statistics.sufficient || premium === null
    ? "Insufficient valid history"
    : premium > 0.05
      ? "Above historical median"
      : premium < -0.05
        ? "Below historical median"
        : "Near historical median";
  return {
    available: series.some((point) => typeof point.values[index] === "number"),
    metricId,
    label: historicalMetricLabel(metricId),
    format: historicalMetricFormat(metricId),
    period,
    categories: series.map((point) => point.marketDate),
    values: series.map((point) => typeof point.values[index] === "number" ? point.values[index] : null),
    statistics,
    positionLabel,
    warning: metricId !== requestedMetric
      ? `${historicalMetricLabel(requestedMetric)} is unavailable; ${historicalMetricLabel(metricId)} is shown instead.`
      : null,
  };
}

function finitePrices(values: Array<number | null>): values is number[] {
  return values.every((value) => value !== null && Number.isFinite(value));
}

function position(value: number, low: number, high: number): number {
  if (high <= low) return 50;
  return Math.max(0, Math.min(100, ((value - low) / (high - low)) * 100));
}

export function buildPresentationValuationSummary(input: {
  overview: CompanyOverview;
  methods: readonly PresentationValuationSummaryMethod[];
  comps: PresentationCompsModel | null;
  historical: HistoricalValuationModel;
}): PresentationValuationSummary {
  const ranges: Array<Omit<PresentationValuationRange, "lowPosition" | "centralPosition" | "highPosition">> = [];
  const warnings: string[] = [];
  if (input.methods.includes("dcf")) {
    const scenarios = input.overview.valuation.dcf?.scenarios ?? [];
    const bear = scenarios.find(({ id }) => id === "bear")?.impliedSharePrice ?? null;
    const base = scenarios.find(({ id }) => id === "base")?.impliedSharePrice ?? null;
    const bull = scenarios.find(({ id }) => id === "bull")?.impliedSharePrice ?? null;
    const dcfValues = [bear, base, bull];
    if (finitePrices(dcfValues)) {
      ranges.push({
        id: "dcf",
        label: "DCF",
        low: Math.min(...dcfValues),
        central: dcfValues[1],
        high: Math.max(...dcfValues),
      });
    } else warnings.push(input.overview.valuation.dcfStatus);
  }
  if (input.methods.includes("comps")) {
    const range = input.comps?.impliedRange ?? null;
    if (range) ranges.push({ id: "comps", label: `Comps · ${range.metricLabel}`, low: range.low, central: range.central, high: range.high });
    else warnings.push("Comparable-company implied valuation requires at least two valid peers and an applicable target denominator.");
  }
  const historical = input.methods.includes("historical") && input.historical.available
    ? input.historical
    : null;
  if (input.methods.includes("historical") && !historical) {
    warnings.push("Historical valuation context is unavailable for the selected issuer or metric.");
  }
  const currentPrice = input.overview.market.price;
  const scaleValues = ranges.flatMap((range) => [range.low, range.high]);
  if (currentPrice !== null && Number.isFinite(currentPrice)) scaleValues.push(currentPrice);
  const scaleLow = scaleValues.length ? Math.min(...scaleValues) : null;
  const scaleHigh = scaleValues.length ? Math.max(...scaleValues) : null;
  const span = scaleLow !== null && scaleHigh !== null ? scaleHigh - scaleLow : 0;
  const paddedLow = scaleLow === null ? null : Math.max(0, scaleLow - span * 0.08);
  const paddedHigh = scaleHigh === null ? null : scaleHigh + span * 0.08;
  const positioned = paddedLow !== null && paddedHigh !== null
    ? ranges.map((range) => ({
        ...range,
        lowPosition: position(range.low, paddedLow, paddedHigh),
        centralPosition: position(range.central, paddedLow, paddedHigh),
        highPosition: position(range.high, paddedLow, paddedHigh),
      }))
    : [];
  return {
    currentPrice,
    currentPricePosition: currentPrice !== null && paddedLow !== null && paddedHigh !== null
      ? position(currentPrice, paddedLow, paddedHigh)
      : null,
    ranges: positioned,
    historical,
    scaleLow: paddedLow,
    scaleHigh: paddedHigh,
    warnings: [...new Set(warnings.filter(Boolean))],
  };
}

// Alias keeps the summary input readable while preserving the exported model name.
type HistoricalValuationModel = PresentationHistoricalModel;
