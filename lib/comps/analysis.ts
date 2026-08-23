import { enterpriseToEquityValue } from "@/lib/enterprise-value";
import type { CompanyType } from "@/lib/valuation/classification";
import {
  COMPS_METRICS,
  MIN_STAT_OBSERVATIONS,
  type ComparableCompany,
  type ComparableCompanyInput,
  type CompsMetricId,
  type CompsMetricScope,
  type CompsValueState,
  type ImpliedMultipleSource,
  type ImpliedValuationMetric,
  type ImpliedValuationResult,
  type PeerStatistics,
} from "@/lib/comps/types";

const FINANCIAL_TYPES: readonly CompanyType[] = [
  "bank",
  "insurance",
  "brokerDealer",
  "otherFinancial",
];

const VALID_MULTIPLE_INPUTS: Record<
  ImpliedValuationMetric,
  { numerator: CompsMetricId; denominator: CompsMetricId; valueType: "enterprise" | "equity" | "perShare" }
> = {
  enterpriseValueToRevenue: {
    numerator: "enterpriseValue",
    denominator: "revenue",
    valueType: "enterprise",
  },
  enterpriseValueToEbitda: {
    numerator: "enterpriseValue",
    denominator: "ebitda",
    valueType: "enterprise",
  },
  enterpriseValueToEbit: {
    numerator: "enterpriseValue",
    denominator: "ebit",
    valueType: "enterprise",
  },
  priceToEarnings: {
    numerator: "price",
    denominator: "dilutedEps",
    valueType: "perShare",
  },
  priceToFreeCashFlow: {
    numerator: "marketCap",
    denominator: "freeCashFlow",
    valueType: "equity",
  },
};

function valid(value: number | null | undefined): CompsValueState {
  return value === null || value === undefined || !Number.isFinite(value)
    ? { status: "missing", reason: "Canonical value is unavailable." }
    : { status: "valid", value };
}

function unavailable(scope: CompsMetricScope, classification: CompanyType): string | null {
  if (scope === "universal") return null;
  if (FINANCIAL_TYPES.includes(classification)) {
    return "Enterprise-value and industrial operating metrics are not applicable to this financial institution.";
  }
  if (scope === "industrial" && classification === "reit") {
    return "Industrial EBITDA, EBIT, and free-cash-flow metrics are withheld for REITs without canonical FFO/AFFO support.";
  }
  return null;
}

function propagate(state: CompsValueState): Exclude<CompsValueState, { status: "valid" }> {
  if (state.status === "valid") throw new Error("Cannot propagate a valid comparable value.");
  return state;
}

/** Central multiple resolver. React surfaces receive states, never divide financial values. */
export function resolveComparableMultiple(
  numerator: CompsValueState,
  denominator: CompsValueState,
): CompsValueState {
  if (numerator.status !== "valid") return propagate(numerator);
  if (denominator.status !== "valid") return propagate(denominator);
  if (numerator.value <= 0) {
    return { status: "notMeaningful", reason: "The valuation numerator is not positive." };
  }
  if (denominator.value <= 0) {
    return { status: "notMeaningful", reason: "The financial denominator is zero or negative." };
  }
  const value = numerator.value / denominator.value;
  return Number.isFinite(value)
    ? { status: "valid", value }
    : { status: "notMeaningful", reason: "The multiple is not finite." };
}

function resolveSignedYield(numerator: CompsValueState, denominator: CompsValueState): CompsValueState {
  if (numerator.status !== "valid") return propagate(numerator);
  if (denominator.status !== "valid") return propagate(denominator);
  if (denominator.value <= 0) {
    return { status: "notMeaningful", reason: "Market capitalization is zero or negative." };
  }
  const value = numerator.value / denominator.value;
  return Number.isFinite(value)
    ? { status: "valid", value }
    : { status: "notMeaningful", reason: "The yield is not finite." };
}

function resolveNetDebtToEbitda(netDebt: CompsValueState, ebitda: CompsValueState): CompsValueState {
  if (netDebt.status !== "valid") return propagate(netDebt);
  if (ebitda.status !== "valid") return propagate(ebitda);
  if (ebitda.value <= 0) {
    return { status: "notMeaningful", reason: "EBITDA is zero or negative." };
  }
  const value = netDebt.value / ebitda.value;
  return Number.isFinite(value)
    ? { status: "valid", value }
    : { status: "notMeaningful", reason: "The leverage ratio is not finite." };
}

export function buildComparableCompany(input: ComparableCompanyInput): ComparableCompany {
  const values = Object.fromEntries(
    COMPS_METRICS.map((metric) => {
      const reason = unavailable(metric.scope, input.classification);
      return [
        metric.id,
        reason
          ? ({ status: "notApplicable", reason } satisfies CompsValueState)
          : valid(input.values[metric.id]),
      ];
    }),
  ) as Record<CompsMetricId, CompsValueState>;

  for (const [metricId, inputs] of Object.entries(VALID_MULTIPLE_INPUTS) as Array<
    [ImpliedValuationMetric, (typeof VALID_MULTIPLE_INPUTS)[ImpliedValuationMetric]]
  >) {
    const reason = unavailable(
      COMPS_METRICS.find((metric) => metric.id === metricId)!.scope,
      input.classification,
    );
    values[metricId] = reason
      ? { status: "notApplicable", reason }
      : resolveComparableMultiple(values[inputs.numerator], values[inputs.denominator]);
  }

  const leverageReason = unavailable("industrial", input.classification);
  values.netDebtToEbitda = leverageReason
    ? { status: "notApplicable", reason: leverageReason }
    : resolveNetDebtToEbitda(values.netDebt, values.ebitda);

  const yieldReason = unavailable("industrial", input.classification);
  values.freeCashFlowYield = yieldReason
    ? { status: "notApplicable", reason: yieldReason }
    : resolveSignedYield(values.freeCashFlow, values.marketCap);

  const warnings: string[] = [];
  if (FINANCIAL_TYPES.includes(input.classification)) {
    warnings.push("Reduced financial-institution metric set: enterprise-value analysis is withheld.");
  }
  if (input.classification === "reit") {
    warnings.push("Reduced REIT metric set: FFO/AFFO is not canonically available in Phase 6A.");
  }
  if (input.classification === "unknown") {
    warnings.push("Issuer classification is unavailable; metric applicability requires analyst review.");
  }
  if (input.marketPriceAsOf && input.fiscalPeriodEnd && input.marketPriceAsOf !== input.fiscalPeriodEnd) {
    warnings.push("Current market data is paired with the latest completed fiscal-year financials.");
  }

  return { ...input, values, warnings };
}

function percentile(sorted: number[], position: number): number {
  const index = (sorted.length - 1) * position;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (index - lower);
}

export function computePeerStatistics(
  peers: readonly ComparableCompany[],
  metricId: CompsMetricId,
): PeerStatistics {
  const observations = peers
    .map((peer) => peer.values[metricId])
    .filter((state): state is Extract<CompsValueState, { status: "valid" }> => state.status === "valid")
    .map((state) => state.value)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const count = observations.length;
  const sufficient = count >= MIN_STAT_OBSERVATIONS;
  const quality: PeerStatistics["quality"] = !sufficient
    ? "unavailable"
    : count === 2
      ? "weak"
      : count < 5
        ? "adequate"
        : "strong";

  return {
    metricId,
    observationCount: count,
    quality,
    low: sufficient ? observations[0] : null,
    percentile25: count >= 4 ? percentile(observations, 0.25) : null,
    median: sufficient ? percentile(observations, 0.5) : null,
    mean: sufficient ? observations.reduce((sum, value) => sum + value, 0) / count : null,
    percentile75: count >= 4 ? percentile(observations, 0.75) : null,
    high: sufficient ? observations.at(-1)! : null,
  };
}

export function computeAllPeerStatistics(
  peers: readonly ComparableCompany[],
): Record<CompsMetricId, PeerStatistics> {
  return Object.fromEntries(
    COMPS_METRICS.map((metric) => [metric.id, computePeerStatistics(peers, metric.id)]),
  ) as Record<CompsMetricId, PeerStatistics>;
}

function impliedFailure(
  metricId: ImpliedValuationMetric,
  sourceLabel: string,
  state: Exclude<CompsValueState, { status: "valid" }>,
): ImpliedValuationResult {
  return {
    status: state.status,
    reason: state.reason,
    metricId,
    sourceLabel,
    selectedMultiple: null,
    targetDenominator: null,
    impliedEnterpriseValue: null,
    impliedEquityValue: null,
    dilutedShares: null,
    impliedSharePrice: null,
    currentPrice: null,
    upsideDownside: null,
  };
}

function resolveMultipleSource(
  peers: readonly ComparableCompany[],
  statistics: PeerStatistics,
  metricId: ImpliedValuationMetric,
  source: ImpliedMultipleSource,
): { state: CompsValueState; label: string } {
  if (source.type === "peer") {
    const peer = peers.find((candidate) => candidate.ticker === source.ticker);
    return peer
      ? { state: peer.values[metricId], label: peer.ticker }
      : { state: { status: "missing", reason: "Selected peer is unavailable." }, label: source.ticker };
  }
  const value = statistics[source.statistic];
  return {
    state: value === null
      ? { status: "missing", reason: `Peer ${source.statistic} requires at least ${MIN_STAT_OBSERVATIONS} valid observations.` }
      : { status: "valid", value },
    label: `Peer ${source.statistic}`,
  };
}

export function calculateImpliedValuation(input: {
  target: ComparableCompany;
  peers: readonly ComparableCompany[];
  metricId: ImpliedValuationMetric;
  source: ImpliedMultipleSource;
  statistics?: PeerStatistics;
}): ImpliedValuationResult {
  const { target, peers, metricId, source } = input;
  const statistics = input.statistics ?? computePeerStatistics(peers, metricId);
  const selected = resolveMultipleSource(peers, statistics, metricId, source);
  if (selected.state.status !== "valid") return impliedFailure(metricId, selected.label, selected.state);

  const definition = VALID_MULTIPLE_INPUTS[metricId];
  const denominator = target.values[definition.denominator];
  if (denominator.status !== "valid") return impliedFailure(metricId, selected.label, denominator);
  if (denominator.value <= 0) {
    return impliedFailure(metricId, selected.label, {
      status: "notMeaningful",
      reason: "The target financial denominator is zero or negative.",
    });
  }

  const shares = target.values.dilutedShares;
  if (shares.status !== "valid") return impliedFailure(metricId, selected.label, shares);
  if (shares.value <= 0) {
    return impliedFailure(metricId, selected.label, {
      status: "notMeaningful",
      reason: "Target diluted weighted-average shares are zero or negative.",
    });
  }

  const impliedValue = selected.state.value * denominator.value;
  let impliedEnterpriseValue: number | null = null;
  let impliedEquityValue: number | null = definition.valueType === "perShare"
    ? impliedValue * shares.value
    : impliedValue;
  if (definition.valueType === "enterprise") {
    const netDebt = target.values.netDebt;
    if (netDebt.status !== "valid") return impliedFailure(metricId, selected.label, netDebt);
    impliedEnterpriseValue = impliedValue;
    impliedEquityValue = enterpriseToEquityValue({
      enterpriseValue: impliedValue,
      netDebt: netDebt.value,
      minorityInterest: target.minorityInterest,
    });
  }

  if (impliedEquityValue === null || !Number.isFinite(impliedEquityValue) || impliedEquityValue <= 0) {
    return impliedFailure(metricId, selected.label, {
      status: "notMeaningful",
      reason: "The implied equity value is zero or negative after the canonical enterprise-value bridge.",
    });
  }

  const impliedSharePrice = definition.valueType === "perShare"
    ? impliedValue
    : impliedEquityValue / shares.value;
  const currentPriceState = target.values.price;
  const currentPrice = currentPriceState.status === "valid" ? currentPriceState.value : null;
  const upsideDownside = currentPrice !== null && currentPrice > 0
    ? impliedSharePrice / currentPrice - 1
    : null;

  return {
    status: "valid",
    reason: null,
    metricId,
    sourceLabel: selected.label,
    selectedMultiple: selected.state.value,
    targetDenominator: denominator.value,
    impliedEnterpriseValue,
    impliedEquityValue,
    dilutedShares: shares.value,
    impliedSharePrice,
    currentPrice,
    upsideDownside,
  };
}

export function targetPremiumDiscount(
  target: ComparableCompany,
  statistic: PeerStatistics,
): number | null {
  const targetValue = target.values[statistic.metricId];
  if (
    targetValue.status !== "valid" ||
    targetValue.value <= 0 ||
    statistic.median === null ||
    statistic.median <= 0
  ) return null;
  const value = targetValue.value / statistic.median - 1;
  return Number.isFinite(value) ? value : null;
}

export interface ComparableMetricExplanation {
  formula: string | null;
  components: Array<{ metricId: CompsMetricId; state: CompsValueState }>;
}

/** Formula metadata for calculated-cell disclosure; it performs no new calculation. */
export function explainComparableMetric(
  company: ComparableCompany,
  metricId: CompsMetricId,
): ComparableMetricExplanation {
  const multiple = VALID_MULTIPLE_INPUTS[metricId as ImpliedValuationMetric];
  if (multiple) {
    return {
      formula: `${multiple.numerator} / ${multiple.denominator}`,
      components: [multiple.numerator, multiple.denominator].map((id) => ({
        metricId: id,
        state: company.values[id],
      })),
    };
  }
  if (metricId === "freeCashFlowYield") {
    return {
      formula: "freeCashFlow / marketCap",
      components: ["freeCashFlow", "marketCap"].map((id) => ({
        metricId: id as CompsMetricId,
        state: company.values[id as CompsMetricId],
      })),
    };
  }
  if (metricId === "netDebtToEbitda") {
    return {
      formula: "netDebt / ebitda",
      components: ["netDebt", "ebitda"].map((id) => ({
        metricId: id as CompsMetricId,
        state: company.values[id as CompsMetricId],
      })),
    };
  }
  return { formula: null, components: [] };
}

export function mixedPeerGroupWarning(
  target: ComparableCompany,
  peers: readonly ComparableCompany[],
): string | null {
  const types = new Set(peers.map((peer) => peer.classification));
  types.add(target.classification);
  return types.size > 1
    ? "This peer group mixes issuer classifications. Applicability is evaluated company by company."
    : null;
}
