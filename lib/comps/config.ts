import {
  COMPS_METRICS,
  DEFAULT_COMPS_METRICS,
  IMPLIED_VALUATION_METRICS,
  MAX_COMPS_PEERS,
  type CompsMetricId,
  type ImpliedMultipleSource,
  type ImpliedValuationMetric,
} from "@/lib/comps/types";

export const COMPS_CONFIG_VERSION = 1 as const;
export const COMPS_STORAGE_PREFIX = "company-research:comps:v1";

export interface CompsConfig {
  version: typeof COMPS_CONFIG_VERSION;
  peers: string[];
  selectedMetrics: CompsMetricId[];
  impliedMetric: ImpliedValuationMetric;
  impliedSource: ImpliedMultipleSource;
}

const TICKER_PATTERN = /^[A-Z0-9][A-Z0-9.-]{0,11}$/;
const METRIC_IDS = new Set(COMPS_METRICS.map((metric) => metric.id));
const IMPLIED_IDS = new Set<CompsMetricId>(IMPLIED_VALUATION_METRICS);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function normalizeCompsTicker(value: string): string | null {
  const ticker = value.trim().toUpperCase();
  return TICKER_PATTERN.test(ticker) ? ticker : null;
}

function sanitizePeers(value: unknown, targetTicker: string): string[] {
  if (!Array.isArray(value)) return [];
  const target = normalizeCompsTicker(targetTicker);
  const peers: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const ticker = normalizeCompsTicker(item);
    if (!ticker || ticker === target || peers.includes(ticker)) continue;
    peers.push(ticker);
    if (peers.length === MAX_COMPS_PEERS) break;
  }
  return peers;
}

export function defaultCompsConfig(): CompsConfig {
  return {
    version: COMPS_CONFIG_VERSION,
    peers: [],
    selectedMetrics: [...DEFAULT_COMPS_METRICS],
    impliedMetric: "enterpriseValueToEbitda",
    impliedSource: { type: "statistic", statistic: "median" },
  };
}

export function migrateCompsConfig(value: unknown, targetTicker: string): CompsConfig {
  const fallback = defaultCompsConfig();
  if (!isRecord(value)) return fallback;
  if (typeof value.version === "number" && value.version > COMPS_CONFIG_VERSION) return fallback;

  const peers = sanitizePeers(value.peers, targetTicker);
  const selectedMetrics = Array.isArray(value.selectedMetrics)
    ? [...new Set(value.selectedMetrics.filter(
        (id): id is CompsMetricId => typeof id === "string" && METRIC_IDS.has(id as CompsMetricId),
      ))]
    : fallback.selectedMetrics;

  const impliedMetric =
    typeof value.impliedMetric === "string" && IMPLIED_IDS.has(value.impliedMetric as CompsMetricId)
      ? value.impliedMetric as ImpliedValuationMetric
      : fallback.impliedMetric;

  let impliedSource = fallback.impliedSource;
  if (isRecord(value.impliedSource)) {
    if (
      value.impliedSource.type === "statistic" &&
      ["low", "median", "mean", "high"].includes(String(value.impliedSource.statistic))
    ) {
      impliedSource = {
        type: "statistic",
        statistic: value.impliedSource.statistic as "low" | "median" | "mean" | "high",
      };
    } else if (value.impliedSource.type === "peer" && typeof value.impliedSource.ticker === "string") {
      const ticker = normalizeCompsTicker(value.impliedSource.ticker);
      if (ticker && peers.includes(ticker)) impliedSource = { type: "peer", ticker };
    }
  }

  return {
    version: COMPS_CONFIG_VERSION,
    peers,
    selectedMetrics,
    impliedMetric,
    impliedSource,
  };
}

export function compsStorageKey(targetTicker: string): string {
  return `${COMPS_STORAGE_PREFIX}:${targetTicker.trim().toUpperCase()}`;
}

export function addCompsPeer(config: CompsConfig, value: string, targetTicker: string): CompsConfig {
  const ticker = normalizeCompsTicker(value);
  const target = normalizeCompsTicker(targetTicker);
  if (!ticker || ticker === target || config.peers.includes(ticker) || config.peers.length >= MAX_COMPS_PEERS) {
    return config;
  }
  return { ...config, peers: [...config.peers, ticker] };
}

export function removeCompsPeer(config: CompsConfig, ticker: string): CompsConfig {
  const peers = config.peers.filter((peer) => peer !== ticker);
  const impliedSource = config.impliedSource.type === "peer" && config.impliedSource.ticker === ticker
    ? ({ type: "statistic", statistic: "median" } as const)
    : config.impliedSource;
  return { ...config, peers, impliedSource };
}

export function moveCompsPeer(config: CompsConfig, ticker: string, direction: -1 | 1): CompsConfig {
  const index = config.peers.indexOf(ticker);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= config.peers.length) return config;
  const peers = [...config.peers];
  [peers[index], peers[target]] = [peers[target], peers[index]];
  return { ...config, peers };
}
