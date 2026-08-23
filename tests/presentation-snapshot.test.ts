import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { POST as snapshotPost } from "../app/api/presentation-snapshot/route";
import { latestBalanceSheet } from "../lib/balance-sheet";
import type { CompanyData } from "../lib/company-data";
import {
  defaultPresentationConfig,
  type ComparableCompaniesSlideConfig,
  type DcfSensitivitySlideConfig,
} from "../lib/presentation-config";
import {
  PRESENTATION_CANONICAL_MODEL_VERSION,
  PRESENTATION_SNAPSHOT_MAX_BYTES,
  PRESENTATION_SNAPSHOT_MIME,
  PresentationSnapshotValidationError,
  comparePresentationSourceState,
  parsePresentationSnapshotText,
  serializePresentationSnapshot,
  stablePresentationJson,
  validatePresentationSnapshot,
  validatePresentationSnapshotCreateInput,
  type PresentationExportSnapshot,
  type PresentationSnapshotEntitySource,
} from "../lib/presentation-snapshot";
import {
  createPresentationSnapshot,
  reconstructPresentationSnapshot,
} from "../lib/presentation-snapshot-server";
import { normalizeCompanyFacts, type CompanyFacts } from "../lib/sec/normalize";
import type { PriceHistory } from "../lib/types";

const FIXTURE_DIR = path.join(process.cwd(), "tests", "fixtures");
const CREATED_AT = new Date("2026-08-21T12:00:00.000Z");
const HASH = `sha256:${"a".repeat(64)}`;

const COMPANY_META = {
  AAPL: { cik: "0000320193", name: "Apple Inc.", sic: "3571", description: "Electronic Computers" },
  WFC: { cik: "0000072971", name: "Wells Fargo & Company", sic: "6021", description: "National Commercial Banks" },
  PLD: { cik: "0001045609", name: "Prologis, Inc.", sic: "6798", description: "Real Estate Investment Trusts" },
} as const;

function fixtureCompany(ticker: keyof typeof COMPANY_META): CompanyData {
  const raw = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, `${ticker}.json`), "utf8")) as CompanyFacts;
  const normalized = normalizeCompanyFacts(raw);
  const metadata = COMPANY_META[ticker];
  const financials: CompanyData["financials"] = {
    profile: {
      cik: metadata.cik,
      ticker,
      name: metadata.name,
      sic: metadata.sic,
      sicDescription: metadata.description,
      exchange: "NASDAQ",
    },
    ...normalized,
    fetchedAt: CREATED_AT.toISOString(),
  };
  const points = Array.from({ length: 72 }, (_, index) => {
    const date = new Date(Date.UTC(2020 + Math.floor(index / 12), index % 12 + 1, 0));
    return { date: date.toISOString().slice(0, 10), close: 80 + index * 1.25 };
  });
  const prices: PriceHistory = {
    ticker,
    points,
    latest: points.at(-1)!.close,
    asOf: points.at(-1)!.date,
    change1y: 0.12,
    splits: [],
    source: "Deterministic test market data",
    fetchedAt: CREATED_AT.toISOString(),
  };
  return {
    financials,
    prices,
    marketCap: 3_000_000_000_000,
    enterpriseValue: 3_020_000_000_000,
    latestAnnual: financials.annual.at(-1)?.key ?? null,
    balanceSheet: latestBalanceSheet(financials),
  };
}

function cloneAs(data: CompanyData, ticker: string): CompanyData {
  const cloned = structuredClone(data);
  cloned.financials.profile.ticker = ticker;
  cloned.financials.profile.name = `${ticker} Incorporated`;
  if (cloned.prices) cloned.prices.ticker = ticker;
  return cloned;
}

function sourceEntity(ticker: string): PresentationSnapshotEntitySource {
  return {
    ticker,
    available: true,
    marketDataDate: "2026-07-31",
    latestFiscalPeriod: "2025",
    latestFiscalPeriodEnd: "2025-12-31",
    latestFilingDate: "2026-02-01",
    latestFilingAccession: "0000000000-26-000001",
  };
}

function snapshot(ticker = "AAPL", peers: string[] = []): PresentationExportSnapshot {
  return {
    schemaVersion: 1,
    ticker,
    presentationConfig: defaultPresentationConfig(ticker),
    peerTickers: peers,
    source: {
      canonicalModelVersion: PRESENTATION_CANONICAL_MODEL_VERSION,
      fingerprint: HASH,
      target: sourceEntity(ticker),
      peers: peers.map(sourceEntity),
    },
    generation: {
      createdAt: CREATED_AT.toISOString(),
      presentationConfigVersion: 2,
      configurationFingerprint: HASH,
      migratedFrom: null,
    },
  };
}

function configuredAapl() {
  const config = defaultPresentationConfig("AAPL");
  config.title = "AAPL Investment Committee";
  config.valuationScenario = "bull";
  config.slides[1].enabled = false;
  const comps = config.slides.find((slide): slide is ComparableCompaniesSlideConfig => slide.type === "comparableCompanies")!;
  comps.enabled = true;
  const sensitivity = config.slides.find((slide): slide is DcfSensitivitySlideConfig => slide.type === "dcfSensitivity")!;
  sensitivity.scenarioId = "bull";
  sensitivity.terminalMethod = "exitMultiple";
  const moved = config.slides.splice(config.slides.indexOf(sensitivity), 1)[0];
  config.slides.splice(3, 0, moved);
  return config;
}

describe("presentation snapshot schema and security", () => {
  it("serializes deterministically and round-trips without changing semantics", () => {
    const original = snapshot("AAPL", ["MSFT", "AMZN"]);
    const first = serializePresentationSnapshot(original);
    const second = serializePresentationSnapshot(structuredClone(original));
    assert.equal(first, second);
    assert.deepEqual(parsePresentationSnapshotText(first), original);
  });

  it("migrates the explicit version-zero shape without inventing source equality", () => {
    const migrated = validatePresentationSnapshot({
      schemaVersion: 0,
      ticker: "AAPL",
      createdAt: CREATED_AT.toISOString(),
      config: defaultPresentationConfig("AAPL"),
      peers: ["MSFT"],
    });
    assert.equal(migrated.schemaVersion, 1);
    assert.equal(migrated.generation.migratedFrom, 0);
    assert.equal(migrated.source.fingerprint, null);
    assert.equal(comparePresentationSourceState(migrated.source.fingerprint, HASH), "unverifiable");
  });

  it("rejects malformed JSON, missing versions, and unsupported future versions", () => {
    assert.throws(() => parsePresentationSnapshotText("{bad"), /valid JSON/i);
    assert.throws(() => validatePresentationSnapshot({ ticker: "AAPL" }), /schemaVersion/i);
    assert.throws(() => validatePresentationSnapshot({ schemaVersion: 99 }), /unsupported/i);
  });

  it("rejects invalid, duplicate, target, and excessive peer tickers", () => {
    const config = defaultPresentationConfig("AAPL");
    assert.throws(() => validatePresentationSnapshotCreateInput({ ticker: "AAPL", presentationConfig: config, peerTickers: ["bad ticker"] }), /ticker/i);
    assert.throws(() => validatePresentationSnapshotCreateInput({ ticker: "AAPL", presentationConfig: config, peerTickers: ["MSFT", "MSFT"] }), /unique/i);
    assert.throws(() => validatePresentationSnapshotCreateInput({ ticker: "AAPL", presentationConfig: config, peerTickers: ["AAPL"] }), /target/i);
    assert.throws(() => validatePresentationSnapshotCreateInput({ ticker: "AAPL", presentationConfig: config, peerTickers: Array.from({ length: 11 }, (_, index) => `P${index}`) }), /maximum/i);
  });

  it("rejects malformed slide identifiers, scenarios, configuration, and unexpected fields", () => {
    const invalidId = snapshot();
    invalidId.presentationConfig.slides[0].id = "../escape";
    assert.throws(() => validatePresentationSnapshot(invalidId), /configuration/i);

    const invalidScenario = snapshot();
    const sensitivity = invalidScenario.presentationConfig.slides.find((slide) => slide.type === "dcfSensitivity")!;
    (sensitivity as { scenarioId: string }).scenarioId = "optimistic";
    assert.throws(() => validatePresentationSnapshot(invalidScenario), /configuration/i);

    const unexpected = { ...snapshot(), executableModule: "node:fs" };
    assert.throws(() => validatePresentationSnapshot(unexpected), /unsupported fields/i);
  });

  it("rejects oversized and prototype-polluting input", () => {
    const oversized = JSON.stringify({ schemaVersion: 1, padding: "x".repeat(PRESENTATION_SNAPSHOT_MAX_BYTES) });
    assert.throws(
      () => parsePresentationSnapshotText(oversized),
      (error: unknown) => error instanceof PresentationSnapshotValidationError && error.code === "oversized_snapshot",
    );
    assert.throws(
      () => parsePresentationSnapshotText('{"schemaVersion":1,"__proto__":{"polluted":true}}'),
      (error: unknown) => error instanceof PresentationSnapshotValidationError && error.code === "unsafe_snapshot",
    );
    assert.equal(({} as { polluted?: boolean }).polluted, undefined);
  });

  it("distinguishes matching, changed, and unverifiable source states", () => {
    assert.equal(comparePresentationSourceState(HASH, HASH), "matches");
    assert.equal(comparePresentationSourceState(HASH, `sha256:${"b".repeat(64)}`), "changed");
    assert.equal(comparePresentationSourceState(null, HASH), "unverifiable");
  });
});

describe("presentation snapshot API boundary", () => {
  it("rejects an oversized declared body before parsing", async () => {
    const response = await snapshotPost(new Request("http://localhost/api/presentation-snapshot?action=reconstruct", {
      method: "POST",
      headers: {
        "Content-Length": String(PRESENTATION_SNAPSHOT_MAX_BYTES + 1),
        "Content-Type": PRESENTATION_SNAPSHOT_MIME,
      },
      body: "{}",
    }));
    assert.equal(response.status, 413);
    assert.equal((await response.json() as { code: string }).code, "oversized_snapshot");
  });

  it("returns explicit client errors for malformed JSON and unknown actions", async () => {
    const malformed = await snapshotPost(new Request("http://localhost/api/presentation-snapshot?action=create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad",
    }));
    assert.equal(malformed.status, 400);
    assert.equal((await malformed.json() as { code: string }).code, "invalid_json");

    const unknown = await snapshotPost(new Request("http://localhost/api/presentation-snapshot?action=execute", {
      method: "POST",
      body: "{}",
    }));
    assert.equal(unknown.status, 400);
    assert.match((await unknown.json() as { error: string }).error, /create or reconstruct/i);
  });

  it("rejects wrong snapshot media types before parsing or loading data", async () => {
    const create = await snapshotPost(new Request("http://localhost/api/presentation-snapshot?action=create", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "{}",
    }));
    const reconstruct = await snapshotPost(new Request("http://localhost/api/presentation-snapshot?action=reconstruct", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "{}",
    }));
    assert.equal(create.status, 415);
    assert.equal(reconstruct.status, 415);
    assert.equal((await create.json() as { code: string }).code, "unsupported_media_type");
    assert.equal((await reconstruct.json() as { code: string }).code, "unsupported_media_type");
  });
});

describe("server-side snapshot reconstruction", () => {
  const aapl = fixtureCompany("AAPL");
  const wfc = fixtureCompany("WFC");
  const pld = fixtureCompany("PLD");
  const fixtures = new Map<string, CompanyData>([["AAPL", aapl], ["WFC", wfc], ["PLD", pld]]);
  const loader = async (ticker: string) => {
    const data = fixtures.get(ticker);
    if (!data) throw new Error(`${ticker} unavailable`);
    return structuredClone(data);
  };

  it("reconstructs a configured deck exactly with no browser-local dependency", async () => {
    const input = { ticker: "AAPL", presentationConfig: configuredAapl(), peerTickers: ["WFC", "PLD"] };
    const original = await createPresentationSnapshot(input, { now: CREATED_AT, loadCompany: loader });
    const reconstructed = await reconstructPresentationSnapshot(original.snapshot, { loadCompany: loader });
    assert.equal(reconstructed.sourceState, "matches");
    assert.equal(reconstructed.modelFingerprint, original.modelFingerprint);
    assert.deepEqual(reconstructed.model.config, input.presentationConfig);
    assert.deepEqual(reconstructed.snapshot.peerTickers, input.peerTickers);
    assert.deepEqual(reconstructed.model.slides.map(({ id, enabled }) => ({ id, enabled })), original.model.slides.map(({ id, enabled }) => ({ id, enabled })));
    assert.equal(reconstructed.model.enabledSlides.length, original.model.enabledSlides.length);
    const comps = reconstructed.model.slides.find((slide) => slide.type === "comparableCompanies")!.comps;
    assert.deepEqual(comps?.peers.map(({ ticker }) => ticker), ["WFC", "PLD"]);
    const sensitivity = reconstructed.model.slides.find((slide) => slide.type === "dcfSensitivity")!.sensitivity;
    assert.equal(sensitivity?.scenarioId, "bull");
    assert.equal(sensitivity?.terminalMethod, "exitMultiple");
    assert.equal(sensitivity?.rows.flat().filter(({ isCenter }) => isCenter).length, 1);
    const preferencesSource = fs.readFileSync(path.join(process.cwd(), "lib", "presentation-snapshot-server.ts"), "utf8");
    assert.doesNotMatch(preferencesSource, /localStorage|presentation-preferences|comps\/preferences/);
  });

  it("detects changed canonical source data while preserving configuration authority", async () => {
    const input = { ticker: "AAPL", presentationConfig: configuredAapl(), peerTickers: [] };
    const original = await createPresentationSnapshot(input, { now: CREATED_AT, loadCompany: loader });
    const changedLoader = async (ticker: string) => {
      const data = await loader(ticker);
      data.prices!.latest = data.prices!.latest! + 1;
      data.prices!.points.at(-1)!.close += 1;
      return data;
    };
    const reconstructed = await reconstructPresentationSnapshot(original.snapshot, { loadCompany: changedLoader });
    assert.equal(reconstructed.sourceState, "changed");
    assert.deepEqual(reconstructed.model.config, input.presentationConfig);
    assert.notEqual(reconstructed.modelFingerprint, original.modelFingerprint);
  });

  it("detects a configuration fingerprint mismatch", async () => {
    const artifact = await createPresentationSnapshot(
      { ticker: "AAPL", presentationConfig: configuredAapl(), peerTickers: [] },
      { now: CREATED_AT, loadCompany: loader },
    );
    artifact.snapshot.presentationConfig.title = "Modified outside the builder";
    await assert.rejects(
      reconstructPresentationSnapshot(artifact.snapshot, { loadCompany: loader }),
      /configuration fingerprint/i,
    );
  });

  it("retains bank and REIT industrial DCF suppression", async () => {
    for (const ticker of ["WFC", "PLD"] as const) {
      const artifact = await createPresentationSnapshot(
        { ticker, presentationConfig: defaultPresentationConfig(ticker), peerTickers: [] },
        { now: CREATED_AT, loadCompany: loader },
      );
      const sensitivity = artifact.model.slides.find((slide) => slide.type === "dcfSensitivity")!.sensitivity;
      assert.equal(sensitivity?.available, false);
      assert.match(sensitivity?.reason ?? "", ticker === "WFC" ? /bank/i : /reit/i);
    }
  });

  it("preserves partial peer failure rather than replacing the peer set", async () => {
    const artifact = await createPresentationSnapshot(
      { ticker: "AAPL", presentationConfig: configuredAapl(), peerTickers: ["WFC", "MISS"] },
      { now: CREATED_AT, loadCompany: loader },
    );
    assert.deepEqual(artifact.snapshot.peerTickers, ["WFC", "MISS"]);
    assert.deepEqual(artifact.peerFailures.map(({ ticker }) => ticker), ["MISS"]);
    const comps = artifact.model.slides.find((slide) => slide.type === "comparableCompanies")!.comps;
    assert.deepEqual(comps?.peers.map(({ ticker }) => ticker), ["WFC"]);
    assert.match(comps?.warnings.join(" ") ?? "", /MISS/i);
  });

  it("keeps default and maximum-peer snapshots compact", async () => {
    const defaultArtifact = await createPresentationSnapshot(
      { ticker: "AAPL", presentationConfig: defaultPresentationConfig("AAPL"), peerTickers: [] },
      { now: CREATED_AT, loadCompany: loader },
    );
    const maximumPeers = Array.from({ length: 10 }, (_, index) => `P${index + 1}`);
    const maximumLoader = async (ticker: string) => ticker === "AAPL" ? structuredClone(aapl) : cloneAs(aapl, ticker);
    const maximumArtifact = await createPresentationSnapshot(
      { ticker: "AAPL", presentationConfig: configuredAapl(), peerTickers: maximumPeers },
      { now: CREATED_AT, loadCompany: maximumLoader },
    );
    const defaultBytes = Buffer.byteLength(serializePresentationSnapshot(defaultArtifact.snapshot));
    const maximumBytes = Buffer.byteLength(serializePresentationSnapshot(maximumArtifact.snapshot));
    assert.ok(defaultBytes < 12_000, `default snapshot was ${defaultBytes} bytes`);
    assert.ok(maximumBytes < 20_000, `maximum snapshot was ${maximumBytes} bytes`);
    assert.ok(maximumBytes < PRESENTATION_SNAPSHOT_MAX_BYTES);
  });

  it("uses the existing print renderer and one enabled page per reconstructed slide", async () => {
    const artifact = await createPresentationSnapshot(
      { ticker: "AAPL", presentationConfig: configuredAapl(), peerTickers: [] },
      { now: CREATED_AT, loadCompany: loader },
    );
    const css = fs.readFileSync(path.join(process.cwd(), "app", "globals.css"), "utf8");
    const document = fs.readFileSync(path.join(process.cwd(), "components", "presentation", "PresentationDocument.tsx"), "utf8");
    assert.match(css, /@page presentation/);
    assert.match(css, /presentation-slide-stage\[data-stage-enabled="false"\]/);
    assert.match(document, /model\.enabledSlides/);
    assert.equal(artifact.model.enabledSlides.length, artifact.model.slides.filter(({ enabled }) => enabled).length);
  });

  it("produces identical semantic output for identical input, data, and creation time", async () => {
    const input = { ticker: "AAPL", presentationConfig: configuredAapl(), peerTickers: ["WFC"] };
    const first = await createPresentationSnapshot(input, { now: CREATED_AT, loadCompany: loader });
    const second = await createPresentationSnapshot(input, { now: CREATED_AT, loadCompany: loader });
    assert.equal(serializePresentationSnapshot(first.snapshot), serializePresentationSnapshot(second.snapshot));
    assert.equal(first.modelFingerprint, second.modelFingerprint);
    assert.equal(stablePresentationJson(first.model), stablePresentationJson(second.model));
  });
});
