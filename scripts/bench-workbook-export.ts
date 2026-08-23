import { performance } from "node:perf_hooks";

import { loadCompany } from "../lib/company-data";
import { buildWorkbookExportModel } from "../lib/export/workbook-model";
import { createWorkbook, serializeWorkbook } from "../lib/export/xlsx";

const TICKERS = ["AAPL", "MSFT", "AMZN", "ANET", "AAOI", "ETS", "JPM", "O"] as const;

async function main(): Promise<void> {
  for (const ticker of TICKERS) {
    const totalStart = performance.now();
    const loadStart = performance.now();
    const data = await loadCompany(ticker);
    const loadMs = performance.now() - loadStart;

    const modelStart = performance.now();
    const model = await buildWorkbookExportModel(data);
    const modelMs = performance.now() - modelStart;

    const creationStart = performance.now();
    const workbook = createWorkbook(model);
    const creationMs = performance.now() - creationStart;

    const serializationStart = performance.now();
    const bytes = await serializeWorkbook(workbook);
    const serializationMs = performance.now() - serializationStart;

    console.log(JSON.stringify({
      ticker,
      loadMs: Number(loadMs.toFixed(1)),
      modelMs: Number(modelMs.toFixed(1)),
      workbookMs: Number(creationMs.toFixed(1)),
      serializationMs: Number(serializationMs.toFixed(1)),
      totalMs: Number((performance.now() - totalStart).toFixed(1)),
      fileKiB: Number((bytes.byteLength / 1024).toFixed(1)),
      sheets: workbook.worksheets.length,
      historicalObservations: model.historicalValuation?.data.observations.length ?? 0,
    }));
  }
}

void main();
