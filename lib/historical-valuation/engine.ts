import { buildComparableCompany } from "@/lib/comps/analysis";
import type { CompsValueState } from "@/lib/comps/types";
import { equityToEnterpriseValue } from "@/lib/enterprise-value";
import type { PricePoint } from "@/lib/types";
import type { CompanyType } from "@/lib/valuation/classification";
import {
  HISTORICAL_VALUATION_METRIC_IDS,
  type HistoricalBalanceState,
  type HistoricalFinancialState,
  type HistoricalValuationMetricId,
  type HistoricalValuationObservation,
  type HistoricalValuationPeriod,
  type HistoricalValuationSeriesPoint,
  type HistoricalValuationStatistics,
} from "@/lib/historical-valuation/types";

export const MIN_HISTORICAL_OBSERVATIONS = 6;

interface CurrentPricePoint {
  date: string;
  close: number;
}

interface BuildObservationInput {
  ticker: string;
  companyName: string;
  classification: CompanyType;
  classificationLabel: string;
  marketPriceSource: string;
  prices: readonly CurrentPricePoint[];
  financialStates: readonly HistoricalFinancialState[];
  balanceStates: readonly HistoricalBalanceState[];
}

function isOnOrBefore(date: string | null | undefined, cutoff: string): date is string {
  return Boolean(date && date <= cutoff);
}

export function latestEligible<T extends { availableOn: string }>(
  states: readonly T[],
  marketDate: string,
): T | null {
  let selected: T | null = null;
  for (const state of states) {
    if (state.availableOn > marketDate) break;
    selected = state;
  }
  return selected;
}

function latestFinancialState(
  states: readonly HistoricalFinancialState[],
  marketDate: string,
): HistoricalFinancialState | null {
  let selected: HistoricalFinancialState | null = null;
  for (const state of states) {
    if (state.filingDate > marketDate) break;
    selected = state;
  }
  return selected;
}

/**
 * Select the last observed trading close in each calendar month.
 *
 * Missing months remain missing. We never reach forward to a future session or
 * fabricate a calendar month-end price, and the latest actual close is retained
 * even when the current month is incomplete.
 */
export function sampleMonthEndPrices(
  points: readonly PricePoint[],
  latest?: { price: number | null; asOf: string | null },
): CurrentPricePoint[] {
  const byMonth = new Map<string, CurrentPricePoint>();
  for (const point of [...points].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!Number.isFinite(point.close) || point.close <= 0) continue;
    byMonth.set(point.date.slice(0, 7), { date: point.date, close: point.close });
  }

  const sampled = [...byMonth.values()].sort((a, b) => a.date.localeCompare(b.date));
  if (latest?.asOf && latest.price !== null && Number.isFinite(latest.price) && latest.price > 0) {
    const current = { date: latest.asOf, close: latest.price };
    const index = sampled.findIndex((point) => point.date.slice(0, 7) === latest.asOf!.slice(0, 7));
    if (index >= 0) sampled[index] = current;
    else sampled.push(current);
  }
  return sampled.sort((a, b) => a.date.localeCompare(b.date));
}

function valueAvailable(
  state: HistoricalFinancialState | null,
  key: keyof HistoricalFinancialState["values"],
  marketDate: string,
): number | null {
  if (!state || !isOnOrBefore(state.availableOn[key], marketDate)) return null;
  const value = state.values[key];
  return value !== null && Number.isFinite(value) ? value : null;
}

function shouldBuildEnterpriseValue(classification: CompanyType): boolean {
  return !["bank", "insurance", "brokerDealer", "otherFinancial"].includes(classification);
}

function buildObservation(
  input: Omit<BuildObservationInput, "prices">,
  market: CurrentPricePoint,
): HistoricalValuationObservation {
  const financial = latestFinancialState(input.financialStates, market.date);
  const balance = latestEligible(input.balanceStates, market.date);

  const denominators = {
    revenue: valueAvailable(financial, "revenue", market.date),
    ebitda: valueAvailable(financial, "ebitda", market.date),
    ebit: valueAvailable(financial, "ebit", market.date),
    dilutedEps: valueAvailable(financial, "dilutedEps", market.date),
    freeCashFlow: valueAvailable(financial, "freeCashFlow", market.date),
  };
  const denominatorAvailableOn = {
    revenue: financial?.availableOn.revenue ?? null,
    ebitda: financial?.availableOn.ebitda ?? null,
    ebit: financial?.availableOn.ebit ?? null,
    dilutedEps: financial?.availableOn.dilutedEps ?? null,
    freeCashFlow: financial?.availableOn.freeCashFlow ?? null,
  };

  const fallbackShares = valueAvailable(financial, "dilutedShares", market.date);
  const periodEndShares = balance?.sharesOutstanding ?? null;
  const shares = periodEndShares ?? fallbackShares;
  const shareKind = periodEndShares !== null
    ? "splitAdjustedPeriodEnd" as const
    : fallbackShares !== null
      ? "splitAdjustedDilutedWeightedAverage" as const
      : "unavailable" as const;
  const marketCap = shares !== null && shares > 0 ? market.close * shares : null;
  const netDebt = balance?.netDebt ?? null;
  const enterpriseValue = shouldBuildEnterpriseValue(input.classification)
    ? equityToEnterpriseValue({
        equityValue: marketCap,
        netDebt,
        minorityInterest: balance?.minorityInterest ?? null,
      })
    : null;

  const comparable = buildComparableCompany({
    ticker: input.ticker,
    companyName: input.companyName,
    classification: input.classification,
    classificationLabel: input.classificationLabel,
    fiscalPeriod: financial?.periodKey ?? null,
    fiscalPeriodEnd: financial?.periodEnd ?? null,
    marketPriceAsOf: market.date,
    marketPriceSource: input.marketPriceSource,
    balanceSheetAsOf: balance?.periodEnd ?? null,
    minorityInterest: balance?.minorityInterest ?? null,
    values: {
      price: market.close,
      marketCap,
      enterpriseValue,
      revenue: denominators.revenue,
      ebitda: denominators.ebitda,
      ebit: denominators.ebit,
      dilutedEps: denominators.dilutedEps,
      freeCashFlow: denominators.freeCashFlow,
      dilutedShares: shares,
      netDebt,
    },
  });

  const multiples = Object.fromEntries(
    HISTORICAL_VALUATION_METRIC_IDS.map((metricId) => [metricId, comparable.values[metricId]]),
  ) as Record<HistoricalValuationMetricId, CompsValueState>;

  return {
    marketDate: market.date,
    marketPrice: market.close,
    marketPriceSource: input.marketPriceSource,
    financialPeriod: financial
      ? {
          key: financial.periodKey,
          label: financial.periodLabel,
          end: financial.periodEnd,
          filingDate: financial.filingDate,
        }
      : null,
    balanceSheet: balance
      ? {
          periodKey: balance.periodKey,
          end: balance.periodEnd,
          filingDate: balance.filingDate,
          debtPeriodKey: balance.debtPeriodKey,
          debtEnd: balance.debtPeriodEnd,
          debtFilingDate: balance.debtFilingDate,
          debtStatus: balance.debtStatus,
        }
      : null,
    shareBasis: {
      kind: shareKind,
      value: shares,
      reportedValue: shareKind === "splitAdjustedPeriodEnd"
        ? balance?.sharesReported ?? null
        : financial?.dilutedSharesReported ?? null,
      periodKey: shareKind === "splitAdjustedPeriodEnd"
        ? balance?.periodKey ?? null
        : financial?.periodKey ?? null,
      periodEnd: shareKind === "splitAdjustedPeriodEnd"
        ? balance?.periodEnd ?? null
        : financial?.periodEnd ?? null,
      filingDate: shareKind === "splitAdjustedPeriodEnd"
        ? balance?.sharesFilingDate ?? null
        : financial?.availableOn.dilutedShares ?? null,
      adjustmentFactor: shareKind === "splitAdjustedPeriodEnd"
        ? balance?.shareAdjustmentFactor ?? 1
        : financial?.dilutedShareAdjustmentFactor ?? 1,
      adjustmentStatus: shareKind === "splitAdjustedPeriodEnd"
        ? balance?.shareAdjustmentStatus ?? "unavailable"
        : financial?.dilutedShareAdjustmentStatus ?? "unavailable",
    },
    components: {
      marketCap,
      enterpriseValue,
      cash: balance?.cash ?? null,
      totalDebt: balance?.totalDebt ?? null,
      netDebt,
      minorityInterest: balance?.minorityInterest ?? null,
      denominators,
      denominatorAvailableOn,
    },
    multiples,
  };
}

export function buildHistoricalObservations(
  input: BuildObservationInput,
): HistoricalValuationObservation[] {
  const financialStates = [...input.financialStates].sort((a, b) => a.filingDate.localeCompare(b.filingDate));
  const balanceStates = [...input.balanceStates].sort((a, b) => a.availableOn.localeCompare(b.availableOn));
  return [...input.prices]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((market) => buildObservation({ ...input, financialStates, balanceStates }, market));
}

function percentile(sorted: readonly number[], position: number): number {
  const index = (sorted.length - 1) * position;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (index - lower);
}

function periodCutoff(asOf: string, period: HistoricalValuationPeriod): string | null {
  if (period === "max") return null;
  const years = Number(period.slice(0, -1));
  const date = new Date(`${asOf}T00:00:00Z`);
  date.setUTCFullYear(date.getUTCFullYear() - years);
  return date.toISOString().slice(0, 10);
}

export function observationsForPeriod<T extends { marketDate: string }>(
  observations: readonly T[],
  period: HistoricalValuationPeriod,
): T[] {
  const asOf = observations.at(-1)?.marketDate;
  if (!asOf) return [];
  const cutoff = periodCutoff(asOf, period);
  return cutoff === null
    ? [...observations]
    : observations.filter((observation) => observation.marketDate >= cutoff);
}

function seriesState(
  point: HistoricalValuationSeriesPoint,
  metricId: HistoricalValuationMetricId,
): CompsValueState {
  const index = HISTORICAL_VALUATION_METRIC_IDS.indexOf(metricId);
  const value = point.values[index];
  if (typeof value === "number") return { status: "valid", value };
  if (value === "notMeaningful") return { status: value, reason: "The denominator is zero or negative." };
  if (value === "notApplicable") return { status: value, reason: "This metric is not applicable to the issuer." };
  return { status: "missing", reason: "Required point-in-time inputs are unavailable." };
}

function calculateHistoricalStatistics<T extends { marketDate: string }>(
  observations: readonly T[],
  metricId: HistoricalValuationMetricId,
  period: HistoricalValuationPeriod,
  readState: (observation: T) => CompsValueState,
): HistoricalValuationStatistics {
  const selected = observationsForPeriod(observations, period);
  const current: CompsValueState = observations.at(-1)
    ? readState(observations.at(-1)!)
    : { status: "missing", reason: "No market observations are available." };
  const values = selected
    .map(readState)
    .filter((state): state is Extract<CompsValueState, { status: "valid" }> => state.status === "valid")
    .map((state) => state.value)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const observationCount = values.length;
  const sufficient = observationCount >= MIN_HISTORICAL_OBSERVATIONS;
  const currentValue = current.status === "valid" ? current.value : null;
  const median = sufficient ? percentile(values, 0.5) : null;
  const less = currentValue === null ? 0 : values.filter((value) => value < currentValue).length;
  const equal = currentValue === null ? 0 : values.filter((value) => value === currentValue).length;
  const currentPercentile = sufficient && currentValue !== null
    ? ((less + equal * 0.5) / observationCount) * 100
    : null;
  const premiumDiscount =
    currentValue !== null && currentValue > 0 && median !== null && median > 0
      ? currentValue / median - 1
      : null;

  return {
    metricId,
    period,
    observationCount,
    sufficient,
    current,
    low: sufficient ? values[0] : null,
    percentile25: sufficient ? percentile(values, 0.25) : null,
    median,
    mean: sufficient ? values.reduce((sum, value) => sum + value, 0) / observationCount : null,
    percentile75: sufficient ? percentile(values, 0.75) : null,
    high: sufficient ? values.at(-1)! : null,
    currentPercentile,
    premiumDiscount,
  };
}

export function computeHistoricalStatistics(
  observations: readonly HistoricalValuationObservation[],
  metricId: HistoricalValuationMetricId,
  period: HistoricalValuationPeriod,
): HistoricalValuationStatistics {
  return calculateHistoricalStatistics(
    observations,
    metricId,
    period,
    (observation) => observation.multiples[metricId],
  );
}

export function historicalSeriesState(
  point: HistoricalValuationSeriesPoint,
  metricId: HistoricalValuationMetricId,
): CompsValueState {
  return seriesState(point, metricId);
}

export function computeHistoricalSeriesStatistics(
  series: readonly HistoricalValuationSeriesPoint[],
  metricId: HistoricalValuationMetricId,
  period: HistoricalValuationPeriod,
): HistoricalValuationStatistics {
  return calculateHistoricalStatistics(
    series,
    metricId,
    period,
    (point) => seriesState(point, metricId),
  );
}
