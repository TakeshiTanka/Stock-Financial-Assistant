import { loadCompany, type CompanyData } from "../lib/company-data";
import {
  addPresentationSlide,
  defaultPresentationConfig,
  type ComparableCompaniesSlideConfig,
  type DcfSensitivitySlideConfig,
  type PresentationConfig,
} from "../lib/presentation-config";
import {
  parsePresentationSnapshotText,
  serializePresentationSnapshot,
} from "../lib/presentation-snapshot";
import {
  createPresentationSnapshot,
  reconstructPresentationSnapshot,
} from "../lib/presentation-snapshot-server";

const CROSS_ISSUERS = ["AAPL", "ANET", "AAOI", "JPM", "O"] as const;
const EXPLICIT_PEERS = ["MSFT", "AMZN", "ANET"];
const MAXIMUM_PEERS = ["MSFT", "AMZN", "ANET", "AAOI", "ETS", "COST", "JPM", "O", "NVDA", "TGT"];

function configured(ticker: string, includeComps = false): PresentationConfig {
  const config = defaultPresentationConfig(ticker);
  config.title = `${ticker} Reproducible Research Presentation`;
  config.valuationScenario = "base";
  const comps = config.slides.find((slide): slide is ComparableCompaniesSlideConfig => slide.type === "comparableCompanies");
  if (comps) comps.enabled = includeComps;
  const sensitivity = config.slides.find((slide): slide is DcfSensitivitySlideConfig => slide.type === "dcfSensitivity");
  if (sensitivity) sensitivity.scenarioId = "base";
  return config;
}

function heavyConfig(ticker: string): PresentationConfig {
  let config = configured(ticker);
  const types = ["financialPerformance", "profitability", "freeCashFlow"] as const;
  let index = 0;
  while (config.slides.length < 20) {
    config = addPresentationSlide(config, types[index % types.length]);
    config.slides.at(-1)!.title = `Detailed ${types[index % types.length]} presentation module ${index + 1}`;
    index += 1;
  }
  config.sourceDetail = "detailed";
  return config;
}

async function measure(ticker: string, config: PresentationConfig, peerTickers: string[]) {
  const createStart = performance.now();
  const created = await createPresentationSnapshot({ ticker, presentationConfig: config, peerTickers });
  const createMs = performance.now() - createStart;
  const serialized = serializePresentationSnapshot(created.snapshot);
  const validateStart = performance.now();
  for (let index = 0; index < 100; index += 1) parsePresentationSnapshotText(serialized);
  const validationMs = (performance.now() - validateStart) / 100;
  const reconstructStart = performance.now();
  const reconstructed = await reconstructPresentationSnapshot(created.snapshot);
  const reconstructionMs = performance.now() - reconstructStart;
  const sensitivity = reconstructed.model.slides.find((slide) => slide.type === "dcfSensitivity")?.sensitivity ?? null;
  return {
    ticker,
    peers: peerTickers.length,
    bytes: Buffer.byteLength(serialized),
    createMs: Number(createMs.toFixed(1)),
    validationMs: Number(validationMs.toFixed(3)),
    reconstructionMs: Number(reconstructionMs.toFixed(1)),
    slides: reconstructed.model.slides.length,
    pages: reconstructed.model.enabledSlides.length,
    sourceState: reconstructed.sourceState,
    modelMatch: reconstructed.modelFingerprint === created.modelFingerprint,
    sensitivity: sensitivity?.available ?? false,
    peerFailures: reconstructed.peerFailures.length,
  };
}

async function main() {
  const results = [];
  for (const ticker of CROSS_ISSUERS) {
    results.push(await measure(ticker, configured(ticker), []));
  }
  const explicit = await measure("AAPL", configured("AAPL", true), EXPLICIT_PEERS);
  const maximum = await measure("AAPL", configured("AAPL", true), MAXIMUM_PEERS);
  const heavy = await measure("AAPL", heavyConfig("AAPL"), []);
  console.table([...results, explicit, maximum, heavy]);

  const original = await loadCompany("AAPL");
  const changed = structuredClone(original);
  if (changed.prices?.latest !== null && changed.prices?.latest !== undefined) changed.prices.latest += 1;
  if (changed.prices?.points.length) changed.prices.points.at(-1)!.close += 1;
  const created = await createPresentationSnapshot({
    ticker: "AAPL",
    presentationConfig: configured("AAPL"),
    peerTickers: [],
  }, { loadCompany: async () => structuredClone(original) });
  const stale = await reconstructPresentationSnapshot(created.snapshot, {
    loadCompany: async (): Promise<CompanyData> => structuredClone(changed),
  });
  console.log(JSON.stringify({
    cleanState: {
      configurationMatch: stale.model.config.title === created.model.config.title,
      unchangedSourceState: (await reconstructPresentationSnapshot(created.snapshot, {
        loadCompany: async () => structuredClone(original),
      })).sourceState,
      changedSourceState: stale.sourceState,
    },
    representativeSizes: {
      defaultAapl: results[0].bytes,
      explicitPeers: explicit.bytes,
      maximumPeers: maximum.bytes,
      heavilyConfigured: heavy.bytes,
      bank: results.find(({ ticker }) => ticker === "JPM")?.bytes,
      reit: results.find(({ ticker }) => ticker === "O")?.bytes,
    },
  }, null, 2));
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
