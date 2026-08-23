import { createHash } from "node:crypto";

import { buildComparableCompanyFromData } from "@/lib/comps/company";
import { mapWithConcurrency } from "@/lib/comps/load";
import {
  COMPS_LOAD_CONCURRENCY,
  type PeerLoadFailure,
} from "@/lib/comps/types";
import {
  loadCompany,
  type CompanyData,
} from "@/lib/company-data";
import {
  buildPresentationDataFromCompany,
  buildPresentationViewModel,
  type PresentationViewModel,
} from "@/lib/presentation";
import {
  PRESENTATION_CANONICAL_MODEL_VERSION,
  PRESENTATION_SNAPSHOT_SCHEMA_VERSION,
  PresentationSnapshotValidationError,
  comparePresentationSourceState,
  stablePresentationJson,
  validatePresentationSnapshot,
  validatePresentationSnapshotCreateInput,
  type PresentationExportSnapshot,
  type PresentationSnapshotCreateInput,
  type PresentationSnapshotEntitySource,
  type PresentationSnapshotSource,
  type PresentationSourceState,
} from "@/lib/presentation-snapshot";

export interface PresentationSnapshotArtifact {
  snapshot: PresentationExportSnapshot;
  model: PresentationViewModel;
  modelFingerprint: string;
  peerFailures: PeerLoadFailure[];
}

export interface PresentationSnapshotReconstruction extends PresentationSnapshotArtifact {
  sourceState: PresentationSourceState;
  currentSource: PresentationSnapshotSource;
}

export interface PresentationSnapshotServerOptions {
  now?: Date;
  loadCompany?: (ticker: string) => Promise<CompanyData>;
}

interface LoadedPresentationState {
  target: CompanyData;
  peerData: Array<{ ticker: string; data: CompanyData | null }>;
  peerFailures: PeerLoadFailure[];
  model: PresentationViewModel;
  source: PresentationSnapshotSource;
}

function sha256(value: unknown): string {
  return `sha256:${createHash("sha256").update(stablePresentationJson(value)).digest("hex")}`;
}

function withoutFetchedAt<T extends { fetchedAt: string }>(value: T): Omit<T, "fetchedAt"> {
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => key !== "fetchedAt"),
  ) as Omit<T, "fetchedAt">;
}

function sourceEntity(data: CompanyData): PresentationSnapshotEntitySource {
  const period = data.financials.annual.at(-1) ?? null;
  return {
    ticker: data.financials.profile.ticker,
    available: true,
    marketDataDate: data.prices?.asOf ?? null,
    latestFiscalPeriod: period?.key ?? null,
    latestFiscalPeriodEnd: period?.end ?? null,
    latestFilingDate: period?.filed ?? null,
    latestFilingAccession: period?.accession ?? null,
  };
}

function unavailableSourceEntity(ticker: string): PresentationSnapshotEntitySource {
  return {
    ticker,
    available: false,
    marketDataDate: null,
    latestFiscalPeriod: null,
    latestFiscalPeriodEnd: null,
    latestFilingDate: null,
    latestFilingAccession: null,
  };
}

/**
 * Complete canonical source inputs are hashed, never embedded in the snapshot.
 * Fetch timestamps are excluded so re-fetching identical source data does not
 * create a false staleness signal.
 */
function fingerprintCompany(data: CompanyData): unknown {
  const financials = withoutFetchedAt(data.financials);
  const prices = data.prices ? withoutFetchedAt(data.prices) : null;
  return {
    financials,
    prices,
    marketCap: data.marketCap,
    enterpriseValue: data.enterpriseValue,
    latestAnnual: data.latestAnnual,
    balanceSheet: data.balanceSheet,
  };
}

function sourceFingerprint(
  target: CompanyData,
  peers: readonly { ticker: string; data: CompanyData | null }[],
): string {
  return sha256({
    canonicalModelVersion: PRESENTATION_CANONICAL_MODEL_VERSION,
    target: fingerprintCompany(target),
    peers: peers.map(({ ticker, data }) => ({
      ticker,
      data: data ? fingerprintCompany(data) : null,
    })),
  });
}

export function presentationConfigurationFingerprint(input: PresentationSnapshotCreateInput): string {
  return sha256({
    ticker: input.ticker,
    presentationConfig: input.presentationConfig,
    peerTickers: input.peerTickers,
  });
}

export function presentationModelFingerprint(model: PresentationViewModel): string {
  return sha256(model);
}

function peerError(ticker: string, reason: unknown): PeerLoadFailure {
  return {
    ticker,
    reason: reason instanceof Error && reason.message ? reason.message : "Peer data could not be loaded.",
  };
}

async function loadPresentationState(
  input: PresentationSnapshotCreateInput,
  options: PresentationSnapshotServerOptions,
): Promise<LoadedPresentationState> {
  const loader = options.loadCompany ?? loadCompany;
  const target = await loader(input.ticker);
  const settled = await mapWithConcurrency(
    input.peerTickers,
    COMPS_LOAD_CONCURRENCY,
    (ticker) => loader(ticker),
  );
  const peerData = settled.map((result, index) => ({
    ticker: input.peerTickers[index],
    data: result.status === "fulfilled" ? result.value : null,
  }));
  const peerFailures = settled.flatMap((result, index) =>
    result.status === "rejected" ? [peerError(input.peerTickers[index], result.reason)] : [],
  );

  const presentationData = buildPresentationDataFromCompany(target);
  if (presentationData.valuation) {
    presentationData.valuation = {
      ...presentationData.valuation,
      compsPeers: peerData.flatMap(({ data }) => data ? [buildComparableCompanyFromData(data)] : []),
      compsFailures: peerFailures,
    };
  }
  const model = buildPresentationViewModel(presentationData, input.presentationConfig);
  const source: PresentationSnapshotSource = {
    canonicalModelVersion: PRESENTATION_CANONICAL_MODEL_VERSION,
    fingerprint: sourceFingerprint(target, peerData),
    target: sourceEntity(target),
    peers: peerData.map(({ ticker, data }) => data ? sourceEntity(data) : unavailableSourceEntity(ticker)),
  };
  return { target, peerData, peerFailures, model, source };
}

export async function createPresentationSnapshot(
  rawInput: unknown,
  options: PresentationSnapshotServerOptions = {},
): Promise<PresentationSnapshotArtifact> {
  const input = validatePresentationSnapshotCreateInput(rawInput);
  const state = await loadPresentationState(input, options);
  const createdAt = (options.now ?? new Date()).toISOString();
  const snapshot: PresentationExportSnapshot = {
    schemaVersion: PRESENTATION_SNAPSHOT_SCHEMA_VERSION,
    ticker: input.ticker,
    presentationConfig: input.presentationConfig,
    peerTickers: input.peerTickers,
    source: state.source,
    generation: {
      createdAt,
      presentationConfigVersion: input.presentationConfig.version,
      configurationFingerprint: presentationConfigurationFingerprint(input),
      migratedFrom: null,
    },
  };
  return {
    snapshot: validatePresentationSnapshot(snapshot),
    model: state.model,
    modelFingerprint: presentationModelFingerprint(state.model),
    peerFailures: state.peerFailures,
  };
}

export async function reconstructPresentationSnapshot(
  rawSnapshot: unknown,
  options: PresentationSnapshotServerOptions = {},
): Promise<PresentationSnapshotReconstruction> {
  const snapshot = validatePresentationSnapshot(rawSnapshot);
  const input: PresentationSnapshotCreateInput = {
    ticker: snapshot.ticker,
    presentationConfig: snapshot.presentationConfig,
    peerTickers: snapshot.peerTickers,
  };
  const configurationFingerprint = presentationConfigurationFingerprint(input);
  if (
    snapshot.generation.configurationFingerprint !== null &&
    snapshot.generation.configurationFingerprint !== configurationFingerprint
  ) {
    throw new PresentationSnapshotValidationError(
      "Snapshot configuration fingerprint does not match its configuration.",
      "invalid_snapshot",
    );
  }
  const state = await loadPresentationState(input, options);
  return {
    snapshot,
    model: state.model,
    modelFingerprint: presentationModelFingerprint(state.model),
    peerFailures: state.peerFailures,
    sourceState: comparePresentationSourceState(snapshot.source.fingerprint, state.source.fingerprint),
    currentSource: state.source,
  };
}
