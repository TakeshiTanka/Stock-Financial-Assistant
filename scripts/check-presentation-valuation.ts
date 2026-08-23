import { performance } from "node:perf_hooks";

import { loadComparablePeers } from "../lib/comps/load";
import { loadCompany } from "../lib/company-data";
import {
  buildPresentationDataFromCompany,
  buildPresentationViewModel,
} from "../lib/presentation";
import { defaultPresentationConfig } from "../lib/presentation-config";

const TICKERS = ["AAPL", "ANET", "AAOI", "JPM", "O"] as const;

function countInvalid(value: unknown): number {
  const text = JSON.stringify(value);
  return ["NaN", "Infinity", "undefined"].filter((token) => text.includes(token)).length;
}

async function main(): Promise<void> {
  const rows: Array<Record<string, string | number | boolean>> = [];

  for (const ticker of TICKERS) {
    const started = performance.now();
    const company = await loadCompany(ticker);
    const loaded = performance.now();
    const data = buildPresentationDataFromCompany(company);
    const model = buildPresentationViewModel(data, defaultPresentationConfig(ticker));
    const built = performance.now();
    const historical = model.slides.find(({ type }) => type === "historicalValuation")?.historicalValuation;
    const sensitivity = model.slides.find(({ type }) => type === "dcfSensitivity")?.sensitivity;
    const summary = model.slides.find(({ type }) => type === "valuationSummary")?.valuationSummary;
    const invalid = countInvalid(model);
    if (invalid) throw new Error(`${ticker} presentation contains invalid serialized values.`);
    rows.push({
      ticker,
      loadMs: Number((loaded - started).toFixed(1)),
      modelMs: Number((built - loaded).toFixed(1)),
      slides: model.enabledSlides.length,
      historical: Boolean(historical?.available),
      historyPoints: historical?.values.length ?? 0,
      sensitivity: Boolean(sensitivity?.available),
      summaryRanges: summary?.ranges.length ?? 0,
      invalid,
    });
  }

  const aapl = await loadCompany("AAPL");
  const peerLoad = await loadComparablePeers(["MSFT", "AMZN", "ANET"]);
  const data = buildPresentationDataFromCompany(aapl);
  if (!data.valuation) throw new Error("AAPL presentation valuation data is unavailable.");
  data.valuation = {
    ...data.valuation,
    compsPeers: peerLoad.peers,
    compsFailures: peerLoad.failures,
  };
  const config = defaultPresentationConfig("AAPL");
  const compsConfig = config.slides.find((slide) => slide.type === "comparableCompanies");
  if (compsConfig) compsConfig.enabled = true;
  const compsModel = buildPresentationViewModel(data, config);
  const comps = compsModel.slides.find(({ type }) => type === "comparableCompanies")?.comps;
  if (!comps?.available || !comps.impliedRange) {
    throw new Error("Representative AAPL comparable-company presentation did not resolve.");
  }

  console.table(rows);
  console.log(JSON.stringify({
    compsTarget: comps.target.ticker,
    peersRequested: 3,
    peersAvailable: comps.totalPeerCount,
    metrics: comps.metrics.map(({ id }) => id),
    impliedMetric: comps.impliedRange.metricId,
    impliedCentral: comps.impliedRange.central,
    failures: peerLoad.failures,
  }, null, 2));
}

void main();
