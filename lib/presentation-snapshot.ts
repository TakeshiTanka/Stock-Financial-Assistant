import { normalizeCompsTicker } from "@/lib/comps/config";
import { MAX_COMPS_PEERS } from "@/lib/comps/types";
import {
  PRESENTATION_CONFIG_VERSION,
  migratePresentationConfig,
  type PresentationConfig,
} from "@/lib/presentation-config";

export const PRESENTATION_SNAPSHOT_SCHEMA_VERSION = 1 as const;
export const PRESENTATION_SNAPSHOT_MIME = "application/vnd.company-research.presentation+json";
export const PRESENTATION_SNAPSHOT_MAX_BYTES = 48 * 1024;
export const PRESENTATION_SNAPSHOT_REQUEST_MAX_BYTES = 64 * 1024;
export const PRESENTATION_CANONICAL_MODEL_VERSION = "presentation-canonical-v1";

const HASH_PATTERN = /^sha256:[0-9a-f]{64}$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const UNSAFE_KEYS = new Set(["__proto__", "prototype", "constructor"]);

export type PresentationSourceState = "matches" | "changed" | "unverifiable";

export interface PresentationSnapshotEntitySource {
  ticker: string;
  available: boolean;
  marketDataDate: string | null;
  latestFiscalPeriod: string | null;
  latestFiscalPeriodEnd: string | null;
  latestFilingDate: string | null;
  latestFilingAccession: string | null;
}

export interface PresentationSnapshotSource {
  canonicalModelVersion: typeof PRESENTATION_CANONICAL_MODEL_VERSION;
  fingerprint: string | null;
  target: PresentationSnapshotEntitySource;
  peers: PresentationSnapshotEntitySource[];
}

export interface PresentationSnapshotGeneration {
  createdAt: string;
  presentationConfigVersion: typeof PRESENTATION_CONFIG_VERSION;
  configurationFingerprint: string | null;
  migratedFrom: 0 | null;
}

export interface PresentationExportSnapshot {
  schemaVersion: typeof PRESENTATION_SNAPSHOT_SCHEMA_VERSION;
  ticker: string;
  presentationConfig: PresentationConfig;
  peerTickers: string[];
  source: PresentationSnapshotSource;
  generation: PresentationSnapshotGeneration;
}

export interface PresentationSnapshotCreateInput {
  ticker: string;
  presentationConfig: PresentationConfig;
  peerTickers: string[];
}

export class PresentationSnapshotValidationError extends Error {
  constructor(
    message: string,
    readonly code:
      | "invalid_json"
      | "missing_version"
      | "unsupported_version"
      | "invalid_snapshot"
      | "oversized_snapshot"
      | "unsafe_snapshot",
  ) {
    super(message);
    this.name = "PresentationSnapshotValidationError";
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function fail(message: string, code: PresentationSnapshotValidationError["code"] = "invalid_snapshot"): never {
  throw new PresentationSnapshotValidationError(message, code);
}

function assertSafeTree(value: unknown, depth = 0): void {
  if (depth > 12) fail("Snapshot nesting exceeds the supported depth.", "unsafe_snapshot");
  if (Array.isArray(value)) {
    for (const item of value) assertSafeTree(item, depth + 1);
    return;
  }
  if (!isRecord(value)) return;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    fail("Snapshot objects must use plain JSON structures.", "unsafe_snapshot");
  }
  for (const [key, item] of Object.entries(value)) {
    if (UNSAFE_KEYS.has(key)) fail(`Snapshot contains the unsafe key ${key}.`, "unsafe_snapshot");
    assertSafeTree(item, depth + 1);
  }
}

function assertKeys(value: Record<string, unknown>, allowed: readonly string[], label: string): void {
  const allowedSet = new Set(allowed);
  const unexpected = Object.keys(value).filter((key) => !allowedSet.has(key));
  if (unexpected.length) fail(`${label} contains unsupported fields: ${unexpected.join(", ")}.`);
}

function sortedJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedJsonValue);
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .filter((key) => value[key] !== undefined)
      .map((key) => [key, sortedJsonValue(value[key])]),
  );
}

export function stablePresentationJson(value: unknown, pretty = false): string {
  return JSON.stringify(sortedJsonValue(value), null, pretty ? 2 : undefined);
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function validDate(value: unknown): value is string {
  return typeof value === "string" && ISO_DATE_PATTERN.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`));
}

function nullableDate(value: unknown, label: string): string | null {
  if (value === null) return null;
  if (!validDate(value)) fail(`${label} must be an ISO date or null.`);
  return value;
}

function nullableText(value: unknown, label: string, maxLength: number): string | null {
  if (value === null) return null;
  if (typeof value !== "string" || !value.length || value.length > maxLength) {
    fail(`${label} must be a bounded string or null.`);
  }
  return value;
}

function canonicalTicker(value: unknown, label: string): string {
  if (typeof value !== "string") fail(`${label} must be a ticker symbol.`);
  const ticker = normalizeCompsTicker(value);
  if (!ticker || ticker !== value) fail(`${label} must use normalized uppercase ticker syntax.`);
  return ticker;
}

function canonicalPeers(value: unknown, target: string): string[] {
  if (!Array.isArray(value)) fail("peerTickers must be an array.");
  if (value.length > MAX_COMPS_PEERS) fail(`A maximum of ${MAX_COMPS_PEERS} peers is supported.`);
  const peers = value.map((item, index) => canonicalTicker(item, `peerTickers[${index}]`));
  if (peers.includes(target)) fail("The target company cannot also be a peer.");
  if (new Set(peers).size !== peers.length) fail("Peer tickers must be unique.");
  return peers;
}

function canonicalConfig(value: unknown, ticker: string): PresentationConfig {
  if (!isRecord(value)) fail("presentationConfig must be an object.");
  assertSafeTree(value);
  const config = migratePresentationConfig(value, ticker);
  if (value.version !== PRESENTATION_CONFIG_VERSION) {
    fail(`Presentation configuration version ${String(value.version)} is unsupported.`);
  }
  if (value.companyTicker !== ticker) fail("Presentation configuration ticker does not match the snapshot ticker.");
  if (stablePresentationJson(value) !== stablePresentationJson(config)) {
    fail("Presentation configuration is malformed or contains unsupported values.");
  }
  return config;
}

function entitySource(value: unknown, expectedTicker: string, label: string): PresentationSnapshotEntitySource {
  if (!isRecord(value)) fail(`${label} must be an object.`);
  assertKeys(value, [
    "ticker",
    "available",
    "marketDataDate",
    "latestFiscalPeriod",
    "latestFiscalPeriodEnd",
    "latestFilingDate",
    "latestFilingAccession",
  ], label);
  const ticker = canonicalTicker(value.ticker, `${label}.ticker`);
  if (ticker !== expectedTicker) fail(`${label}.ticker does not match the configured ticker.`);
  if (typeof value.available !== "boolean") fail(`${label}.available must be boolean.`);
  return {
    ticker,
    available: value.available,
    marketDataDate: nullableDate(value.marketDataDate, `${label}.marketDataDate`),
    latestFiscalPeriod: nullableText(value.latestFiscalPeriod, `${label}.latestFiscalPeriod`, 32),
    latestFiscalPeriodEnd: nullableDate(value.latestFiscalPeriodEnd, `${label}.latestFiscalPeriodEnd`),
    latestFilingDate: nullableDate(value.latestFilingDate, `${label}.latestFilingDate`),
    latestFilingAccession: nullableText(value.latestFilingAccession, `${label}.latestFilingAccession`, 40),
  };
}

function sourceMetadata(
  value: unknown,
  ticker: string,
  peers: readonly string[],
  allowUnverifiable: boolean,
): PresentationSnapshotSource {
  if (!isRecord(value)) fail("source must be an object.");
  assertKeys(value, ["canonicalModelVersion", "fingerprint", "target", "peers"], "source");
  if (value.canonicalModelVersion !== PRESENTATION_CANONICAL_MODEL_VERSION) {
    fail("Snapshot canonical model version is unsupported.");
  }
  if (value.fingerprint !== null && (typeof value.fingerprint !== "string" || !HASH_PATTERN.test(value.fingerprint))) {
    fail("Source fingerprint is malformed.");
  }
  if (value.fingerprint === null && !allowUnverifiable) fail("Source fingerprint is required.");
  if (!Array.isArray(value.peers) || value.peers.length !== peers.length) {
    fail("Source peer metadata does not match the configured peer set.");
  }
  return {
    canonicalModelVersion: PRESENTATION_CANONICAL_MODEL_VERSION,
    fingerprint: value.fingerprint as string | null,
    target: entitySource(value.target, ticker, "source.target"),
    peers: value.peers.map((peer, index) => entitySource(peer, peers[index], `source.peers[${index}]`)),
  };
}

function generationMetadata(value: unknown, allowMigrated: boolean): PresentationSnapshotGeneration {
  if (!isRecord(value)) fail("generation must be an object.");
  assertKeys(value, ["createdAt", "presentationConfigVersion", "configurationFingerprint", "migratedFrom"], "generation");
  const createdAt = typeof value.createdAt === "string" ? new Date(value.createdAt) : null;
  if (!createdAt || !Number.isFinite(createdAt.getTime()) || createdAt.toISOString() !== value.createdAt) {
    fail("generation.createdAt must be an ISO timestamp.");
  }
  if (value.presentationConfigVersion !== PRESENTATION_CONFIG_VERSION) {
    fail("Snapshot presentation configuration version is unsupported.");
  }
  if (
    value.configurationFingerprint !== null &&
    (typeof value.configurationFingerprint !== "string" || !HASH_PATTERN.test(value.configurationFingerprint))
  ) {
    fail("Configuration fingerprint is malformed.");
  }
  if (value.configurationFingerprint === null && !allowMigrated) fail("Configuration fingerprint is required.");
  if (value.migratedFrom !== null && value.migratedFrom !== 0) fail("generation.migratedFrom is invalid.");
  if (value.migratedFrom === 0 && !allowMigrated) fail("A version-one snapshot cannot claim a legacy migration.");
  return {
    createdAt: value.createdAt as string,
    presentationConfigVersion: PRESENTATION_CONFIG_VERSION,
    configurationFingerprint: value.configurationFingerprint as string | null,
    migratedFrom: value.migratedFrom as 0 | null,
  };
}

function validateV1(value: Record<string, unknown>, allowMigrated = false): PresentationExportSnapshot {
  assertKeys(value, ["schemaVersion", "ticker", "presentationConfig", "peerTickers", "source", "generation"], "snapshot");
  if (value.schemaVersion !== PRESENTATION_SNAPSHOT_SCHEMA_VERSION) fail("Snapshot schema version is invalid.");
  const ticker = canonicalTicker(value.ticker, "ticker");
  const peers = canonicalPeers(value.peerTickers, ticker);
  const config = canonicalConfig(value.presentationConfig, ticker);
  const generation = generationMetadata(value.generation, allowMigrated);
  const migrated = generation.migratedFrom === 0;
  return {
    schemaVersion: PRESENTATION_SNAPSHOT_SCHEMA_VERSION,
    ticker,
    presentationConfig: config,
    peerTickers: peers,
    source: sourceMetadata(value.source, ticker, peers, allowMigrated && migrated),
    generation,
  };
}

function migrateV0(value: Record<string, unknown>): PresentationExportSnapshot {
  assertKeys(value, ["schemaVersion", "ticker", "createdAt", "config", "peers"], "legacy snapshot");
  const ticker = canonicalTicker(value.ticker, "ticker");
  const peers = canonicalPeers(value.peers, ticker);
  const config = canonicalConfig(value.config, ticker);
  const unavailable = (symbol: string): PresentationSnapshotEntitySource => ({
    ticker: symbol,
    available: false,
    marketDataDate: null,
    latestFiscalPeriod: null,
    latestFiscalPeriodEnd: null,
    latestFilingDate: null,
    latestFilingAccession: null,
  });
  return validateV1({
    schemaVersion: PRESENTATION_SNAPSHOT_SCHEMA_VERSION,
    ticker,
    presentationConfig: config,
    peerTickers: peers,
    source: {
      canonicalModelVersion: PRESENTATION_CANONICAL_MODEL_VERSION,
      fingerprint: null,
      target: unavailable(ticker),
      peers: peers.map(unavailable),
    },
    generation: {
      createdAt: value.createdAt,
      presentationConfigVersion: PRESENTATION_CONFIG_VERSION,
      configurationFingerprint: null,
      migratedFrom: 0,
    },
  }, true);
}

export function validatePresentationSnapshot(value: unknown): PresentationExportSnapshot {
  assertSafeTree(value);
  if (!isRecord(value)) fail("Snapshot must be a JSON object.");
  if (!("schemaVersion" in value)) fail("Snapshot schemaVersion is required.", "missing_version");
  if (value.schemaVersion === 0) return migrateV0(value);
  if (value.schemaVersion === PRESENTATION_SNAPSHOT_SCHEMA_VERSION) return validateV1(value);
  fail(`Snapshot schema version ${String(value.schemaVersion)} is unsupported.`, "unsupported_version");
}

export function parsePresentationSnapshotText(text: string): PresentationExportSnapshot {
  if (byteLength(text) > PRESENTATION_SNAPSHOT_MAX_BYTES) {
    fail(`Snapshot exceeds the ${PRESENTATION_SNAPSHOT_MAX_BYTES}-byte limit.`, "oversized_snapshot");
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    fail("Snapshot is not valid JSON.", "invalid_json");
  }
  return validatePresentationSnapshot(value);
}

export function validatePresentationSnapshotCreateInput(value: unknown): PresentationSnapshotCreateInput {
  assertSafeTree(value);
  if (!isRecord(value)) fail("Snapshot creation request must be an object.");
  assertKeys(value, ["ticker", "presentationConfig", "peerTickers"], "snapshot creation request");
  const ticker = canonicalTicker(value.ticker, "ticker");
  return {
    ticker,
    presentationConfig: canonicalConfig(value.presentationConfig, ticker),
    peerTickers: canonicalPeers(value.peerTickers, ticker),
  };
}

export function serializePresentationSnapshot(snapshot: PresentationExportSnapshot, pretty = true): string {
  const validated = validatePresentationSnapshot(snapshot);
  const serialized = stablePresentationJson(validated, pretty);
  if (byteLength(serialized) > PRESENTATION_SNAPSHOT_MAX_BYTES) {
    fail(`Snapshot exceeds the ${PRESENTATION_SNAPSHOT_MAX_BYTES}-byte limit.`, "oversized_snapshot");
  }
  return serialized;
}

export function presentationSnapshotFilename(ticker: string): string {
  const symbol = normalizeCompsTicker(ticker) ?? "COMPANY";
  return `${symbol}-presentation-snapshot-v${PRESENTATION_SNAPSHOT_SCHEMA_VERSION}.json`;
}

export function comparePresentationSourceState(
  snapshotFingerprint: string | null,
  currentFingerprint: string | null,
): PresentationSourceState {
  if (!snapshotFingerprint || !currentFingerprint) return "unverifiable";
  return snapshotFingerprint === currentFingerprint ? "matches" : "changed";
}
