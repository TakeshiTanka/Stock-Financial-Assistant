import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";

import { loadCompany } from "../lib/company-data";
import { buildWorkbookExportModel, workbookFilename, type WorkbookExportModel } from "../lib/export/workbook-model";
import { renderWorkbook, workbookSheetNames } from "../lib/export/xlsx";
import { buildCompanyOverview } from "../lib/overview";

const TICKERS = ["AAPL", "MSFT", "AMZN", "ANET", "AAOI", "ETS", "JPM", "O"] as const;
const outputArgument = process.argv.find((argument) => argument.startsWith("--output="))?.slice("--output=".length);

function summaryValue(model: WorkbookExportModel, id: string): number | string | null {
  return model.summary.flatMap((section) => section.rows).find((row) => row.id === id)?.value ?? null;
}

function assertFiniteTree(value: unknown, location = "model"): void {
  if (typeof value === "number") {
    assert.ok(Number.isFinite(value), `${location} contains a non-finite number`);
    return;
  }
  if (value === undefined) return;
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertFiniteTree(item, `${location}[${index}]`));
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) assertFiniteTree(item, `${location}.${key}`);
  }
}

async function inspectWorkbook(bytes: Buffer, expectedSheets: string[]): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Uint8Array.from(bytes).buffer);
  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), expectedSheets);
  assert.equal(new Set(expectedSheets).size, expectedSheets.length);
  for (const sheet of workbook.worksheets) {
    assert.ok(sheet.rowCount > 3, `${sheet.name} is unexpectedly empty`);
    sheet.eachRow((row) => row.eachCell((cell) => {
      if (typeof cell.value === "number") assert.ok(Number.isFinite(cell.value), `${sheet.name}!${cell.address}`);
      if (cell.type === ExcelJS.ValueType.Formula) {
        const result = (cell.value as ExcelJS.CellFormulaValue).result;
        if (typeof result === "number") assert.ok(Number.isFinite(result), `${sheet.name}!${cell.address} formula cache`);
      }
    }));
  }
}

async function main(): Promise<void> {
  for (const ticker of TICKERS) {
    const generatedAt = new Date();
    const data = await loadCompany(ticker);
    const overview = buildCompanyOverview(data);
    const model = await buildWorkbookExportModel(data, { generatedAt });
    assertFiniteTree(model);
    assert.equal(summaryValue(model, "revenue"), overview.financial.revenue, `${ticker} revenue`);
    assert.equal(summaryValue(model, "netIncome"), overview.financial.netIncome, `${ticker} net income`);
    assert.equal(summaryValue(model, "freeCashFlow"), overview.financial.freeCashFlow, `${ticker} FCF`);
    assert.equal(summaryValue(model, "cash"), overview.financial.cashAndInvestments, `${ticker} cash`);
    assert.equal(summaryValue(model, "debt"), overview.financial.debt, `${ticker} debt`);
    assert.equal(summaryValue(model, "netDebt"), overview.financial.netDebt, `${ticker} net debt`);
    assert.equal(summaryValue(model, "operatingMargin"), overview.profitability.operatingMargin, `${ticker} margin`);
    assert.equal(
      summaryValue(model, "dcfBase"),
      overview.valuation.dcf?.scenarios.find((scenario) => scenario.id === "base")?.impliedSharePrice ?? null,
      `${ticker} DCF base`,
    );

    const base = model.dcf?.scenarios.find((scenario) => scenario.id === "base");
    const center = model.sensitivity?.perpetuityGrowth.available ? model.sensitivity.perpetuityGrowth.center : null;
    if (base?.outcome.ok && center?.detail) {
      assert.equal(center.detail.impliedSharePrice, base.outcome.result.impliedSharePrice, `${ticker} sensitivity center`);
    }
    if (ticker === "JPM" || ticker === "O") {
      assert.equal(model.dcf, null, `${ticker} must not export industrial DCF`);
      assert.equal(model.sensitivity, null, `${ticker} must not export industrial sensitivity`);
    }

    const bytes = await renderWorkbook(model);
    await inspectWorkbook(bytes, workbookSheetNames(model));
    if (ticker === "AAPL" && outputArgument) {
      const outputDirectory = path.resolve(outputArgument);
      fs.mkdirSync(outputDirectory, { recursive: true });
      fs.writeFileSync(path.join(outputDirectory, workbookFilename(ticker, generatedAt)), bytes);
    }
    console.log(JSON.stringify({
      ticker,
      sheets: workbookSheetNames(model).length,
      observations: model.historicalValuation?.data.observations.length ?? 0,
      bytes: bytes.byteLength,
      dcf: model.dcf !== null,
    }));
  }
}

void main();
