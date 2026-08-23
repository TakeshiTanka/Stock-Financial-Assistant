import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { before, describe, it } from "node:test";
import ExcelJS, { type Worksheet } from "exceljs";

import { latestBalanceSheet } from "../lib/balance-sheet";
import type { CompanyData } from "../lib/company-data";
import {
  buildWorkbookExportModel,
  workbookFilename,
  type WorkbookExportModel,
} from "../lib/export/workbook-model";
import { parseWorkbookExportRequest } from "../lib/export/request";
import {
  renderWorkbook,
  sanitizeSpreadsheetText,
  workbookSheetNames,
} from "../lib/export/xlsx";
import { buildCompanyOverview } from "../lib/overview";
import {
  buildPresentationDataFromCompany,
  buildPresentationViewModel,
} from "../lib/presentation";
import { defaultPresentationConfig } from "../lib/presentation-config";
import { normalizeCompanyFacts, type CompanyFacts } from "../lib/sec/normalize";
import type { PriceHistory } from "../lib/types";

const FIXTURE_DIR = path.join(process.cwd(), "tests", "fixtures");
const GENERATED_AT = new Date("2026-08-18T12:00:00.000Z");

const SIC: Record<string, string> = {
  AAPL: "3571",
  WFC: "6021",
  PLD: "6798",
};

function fixtureCompany(ticker: "AAPL" | "WFC" | "PLD"): CompanyData {
  const raw = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, `${ticker}.json`), "utf8")) as CompanyFacts;
  const normalized = normalizeCompanyFacts(raw);
  const financials: CompanyData["financials"] = {
    profile: {
      cik: ticker === "AAPL" ? "0000320193" : ticker === "WFC" ? "0000072971" : "0001045609",
      ticker,
      name: ticker === "AAPL" ? "Apple Inc." : ticker === "WFC" ? "Wells Fargo & Company" : "Prologis, Inc.",
      sic: SIC[ticker],
      sicDescription: ticker === "WFC" ? "National Commercial Banks" : ticker === "PLD" ? "Real Estate Investment Trusts" : "Electronic Computers",
      exchange: "NASDAQ",
    },
    ...normalized,
    fetchedAt: GENERATED_AT.toISOString(),
  };
  const points = Array.from({ length: 96 }, (_, index) => {
    const date = new Date(Date.UTC(2018 + Math.floor(index / 12), index % 12 + 1, 0));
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
    fetchedAt: GENERATED_AT.toISOString(),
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

function summaryValue(model: WorkbookExportModel, id: string): number | string | null {
  return model.summary.flatMap((section) => section.rows).find((row) => row.id === id)?.value ?? null;
}

function findRow(sheet: Worksheet, label: string): number {
  for (let row = 1; row <= sheet.rowCount; row += 1) {
    if (sheet.getCell(row, 1).text === label) return row;
  }
  throw new Error(`Could not find ${label} in ${sheet.name}.`);
}

async function openWorkbook(bytes: Buffer): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Uint8Array.from(bytes).buffer);
  return workbook;
}

describe("workbook export request security", () => {
  it("validates, normalizes, deduplicates, and caps export inputs", () => {
    const parsed = parseWorkbookExportRequest(
      "https://example.test/api/export/aapl?peer=msft&peer=MSFT,amzn&quarterly=0&sources=true",
      "aapl",
    );
    assert.equal(parsed.ticker, "AAPL");
    assert.deepEqual(parsed.options.peers, ["MSFT", "AMZN"]);
    assert.equal(parsed.options.includeQuarterly, false);
    assert.equal(parsed.options.includeSources, true);

    assert.throws(() => parseWorkbookExportRequest("https://example.test", "../../etc/passwd"), /invalid/i);
    assert.throws(() => parseWorkbookExportRequest("https://example.test?quarterly=maybe", "AAPL"), /quarterly/);
    assert.throws(
      () => parseWorkbookExportRequest(`https://example.test?${Array.from({ length: 11 }, (_, index) => `peer=P${index}`).join("&")}`, "AAPL"),
      /maximum of 10/i,
    );
  });

  it("sanitizes spreadsheet text without corrupting numeric negatives", () => {
    for (const prefix of ["=", "+", "-", "@"]) assert.equal(sanitizeSpreadsheetText(`${prefix}unsafe`).startsWith("'"), true);
    assert.equal(sanitizeSpreadsheetText("Apple Inc."), "Apple Inc.");
  });

  it("creates deterministic safe filenames", () => {
    assert.equal(workbookFilename("aapl", GENERATED_AT), "AAPL_Financial_Analysis_2026-08-18.xlsx");
    assert.throws(() => workbookFilename("../../AAPL", GENERATED_AT), /invalid/i);
  });
});

describe("canonical workbook export model", () => {
  let aaplData: CompanyData;
  let model: WorkbookExportModel;

  before(async () => {
    aaplData = fixtureCompany("AAPL");
    model = await buildWorkbookExportModel(aaplData, { generatedAt: GENERATED_AT });
  });

  it("reconciles summary and statement values to canonical models", () => {
    const overview = buildCompanyOverview(aaplData);
    assert.equal(summaryValue(model, "revenue"), overview.financial.revenue);
    assert.equal(summaryValue(model, "netIncome"), overview.financial.netIncome);
    assert.equal(summaryValue(model, "freeCashFlow"), overview.financial.freeCashFlow);
    assert.equal(summaryValue(model, "cash"), overview.financial.cashAndInvestments);
    assert.equal(summaryValue(model, "debt"), overview.financial.debt);
    assert.equal(summaryValue(model, "netDebt"), overview.financial.netDebt);
    assert.equal(summaryValue(model, "operatingMargin"), overview.profitability.operatingMargin);

    const latest = aaplData.financials.annual.at(-1)!;
    const revenueRow = model.annualFinancials.sections.flatMap((section) => section.rows).find((row) => row.id === "revenue");
    assert.equal(revenueRow?.values.at(-1)?.value, aaplData.financials.facts.revenue?.[latest.key]?.value);
  });

  it("exports canonical quarterly, ratio, allocation, share, historical, DCF, sensitivity, and source models", () => {
    assert.ok(model.quarterlyFinancials?.sections.length);
    assert.ok(model.ratios.groups.length);
    assert.ok(model.capitalAllocation.years.length);
    assert.ok(model.shareCounts.years.length);
    assert.ok(model.historicalValuation?.data.observations.length);
    assert.ok(model.sources.some((source) => source.sourceType === "SEC filing"));
    assert.ok(model.dcf);
    assert.ok(model.sensitivity?.perpetuityGrowth.available);

    const base = model.dcf?.scenarios.find((scenario) => scenario.id === "base");
    const center = model.sensitivity?.perpetuityGrowth.available
      ? model.sensitivity.perpetuityGrowth.center
      : null;
    assert.equal(base?.outcome.ok, true);
    if (base?.outcome.ok && center?.detail) {
      assert.equal(center.detail.impliedSharePrice, base.outcome.result.impliedSharePrice);
    }
  });

  it("reconciles presentation sensitivity and historical valuation with Excel export", () => {
    const presentationData = buildPresentationDataFromCompany(aaplData);
    const presentation = buildPresentationViewModel(
      presentationData,
      defaultPresentationConfig("AAPL"),
    );
    const sensitivity = presentation.slides.find(({ type }) => type === "dcfSensitivity")?.sensitivity;
    const excelSensitivity = model.sensitivity?.perpetuityGrowth;
    assert.equal(sensitivity?.available, true);
    assert.equal(excelSensitivity?.available, true);
    if (sensitivity?.available && excelSensitivity?.available) {
      assert.equal(sensitivity.centerPrice, excelSensitivity.center.detail?.impliedSharePrice);
    }
    for (const scenarioId of ["bear", "base", "bull"] as const) {
      const matrix = presentationData.valuation?.sensitivity.matrices[scenarioId].perpetuityGrowth;
      const scenario = model.dcf?.scenarios.find(({ id }) => id === scenarioId);
      assert.equal(matrix?.available, true);
      if (matrix?.available && scenario?.outcome.ok) {
        assert.equal(matrix.centerPrice, scenario.outcome.result.impliedSharePrice);
        assert.equal(matrix.rows.flat().filter(({ isCenter }) => isCenter).length, 1);
        assert.equal(matrix.rows.length, 5);
        assert.equal(matrix.rows.every((row) => row.length === 5), true);
      }
    }

    const historical = presentation.slides.find(({ type }) => type === "historicalValuation")?.historicalValuation;
    const excelHistorical = model.historicalValuation?.statistics.enterpriseValueToRevenue;
    assert.equal(historical?.statistics?.median, excelHistorical?.median);
    assert.equal(historical?.statistics?.currentPercentile, excelHistorical?.currentPercentile);
  });

  it("omits unsupported industrial DCF exports for banks and REITs", async () => {
    const bankData = fixtureCompany("WFC");
    const reitData = fixtureCompany("PLD");
    const bank = await buildWorkbookExportModel(bankData, { generatedAt: GENERATED_AT });
    const reit = await buildWorkbookExportModel(reitData, { generatedAt: GENERATED_AT });
    assert.equal(bank.dcf, null);
    assert.equal(bank.sensitivity, null);
    assert.match(bank.dcfStatus, /financial|bank|inappropriate/i);
    assert.equal(reit.dcf, null);
    assert.equal(reit.sensitivity, null);
    assert.match(reit.dcfStatus, /REIT|caution|withheld/i);
    assert.equal(buildPresentationDataFromCompany(bankData).valuation?.sensitivity.matrices.base.perpetuityGrowth.available, false);
    assert.equal(buildPresentationDataFromCompany(reitData).valuation?.sensitivity.matrices.base.perpetuityGrowth.available, false);
  });

  it("keeps comparable companies opt-in instead of inventing peers", () => {
    assert.equal(model.comps, null);
    assert.equal(workbookSheetNames(model).includes("Comparable Companies"), false);
  });
});

describe("XLSX rendering", () => {
  let sourceModel: WorkbookExportModel;
  let rendered: ExcelJS.Workbook;

  before(async () => {
    sourceModel = await buildWorkbookExportModel(fixtureCompany("AAPL"), { generatedAt: GENERATED_AT });
    const testModel = structuredClone(sourceModel);
    testModel.metadata.companyName = "=HYPERLINK(\"https://unsafe.example\",\"unsafe\")";
    const annualRow = testModel.annualFinancials.sections[0].rows[0];
    annualRow.values[0] = { value: 0, status: "knownZero" };
    annualRow.values[1] = { value: null, status: "missing" };
    const quarterlyRow = testModel.quarterlyFinancials!.sections[0].rows[0];
    quarterlyRow.values[0] = { value: quarterlyRow.values[0].value ?? 1, status: "derived", note: "FY less reported YTD quarters" };
    rendered = await openWorkbook(await renderWorkbook(testModel));
  });

  it("creates the expected ordered, unique, nonempty sheets", () => {
    assert.deepEqual(rendered.worksheets.map((sheet) => sheet.name), workbookSheetNames(sourceModel));
    assert.equal(new Set(rendered.worksheets.map((sheet) => sheet.name)).size, rendered.worksheets.length);
    for (const sheet of rendered.worksheets) assert.ok(sheet.rowCount > 3, `${sheet.name} should not be empty`);
  });

  it("preserves numeric zero, blank missing data, numeric formats, and derived notes", () => {
    const annual = rendered.getWorksheet("Annual Financials")!;
    const annualLabel = sourceModel.annualFinancials.sections[0].rows[0].label;
    const annualRow = findRow(annual, annualLabel);
    assert.equal(annual.getCell(annualRow, 2).value, 0);
    assert.equal(annual.getCell(annualRow, 3).value, null);
    assert.match(annual.getCell(annualRow, 2).numFmt, /\$|#,##0/);

    const quarterly = rendered.getWorksheet("Quarterly Financials")!;
    const quarterlyLabel = sourceModel.quarterlyFinancials!.sections[0].rows[0].label;
    const quarterlyRow = findRow(quarterly, quarterlyLabel);
    assert.ok(quarterly.getCell(quarterlyRow, 2).note);
    assert.equal(quarterly.getCell(quarterlyRow, 2).fill.type, "pattern");
  });

  it("uses audited mirror formulas with canonical cached DCF results", () => {
    const dcfSheet = rendered.getWorksheet("DCF")!;
    const enterpriseValueRow = findRow(dcfSheet, "Enterprise value");
    const baseColumn = 3;
    const cell = dcfSheet.getCell(enterpriseValueRow, baseColumn);
    assert.equal(typeof cell.value, "object");
    assert.match((cell.value as ExcelJS.CellFormulaValue).formula, /\+/);
    const base = sourceModel.dcf!.scenarios.find((scenario) => scenario.id === "base")!;
    assert.equal(base.outcome.ok, true);
    if (base.outcome.ok) assert.equal((cell.value as ExcelJS.CellFormulaValue).result, base.outcome.result.enterpriseValue / 1_000_000);
  });

  it("writes true date cells, freezes panes, and retains source accessions", () => {
    const sources = rendered.getWorksheet("Sources")!;
    const headerRow = findRow(sources, "Metric");
    assert.equal(sources.getCell(headerRow, 6).text, "Accession");
    const firstFiled = sources.getColumn(5).values.find((value) => value instanceof Date);
    assert.ok(firstFiled instanceof Date);
    assert.equal(sources.views[0].state, "frozen");
    const historical = rendered.getWorksheet("Historical Valuation")!;
    const firstStatisticRow = findRow(historical, "P/E");
    const percentile = historical.getCell(firstStatisticRow, 9);
    assert.equal(typeof percentile.value, "number");
    assert.equal(percentile.numFmt, "0.0");
  });

  it("neutralizes external text instead of creating formulas", () => {
    const summary = rendered.getWorksheet("Summary")!;
    assert.match(summary.getCell("A1").text, /^'/);
    const formulas: string[] = [];
    for (const sheet of rendered.worksheets) {
      sheet.eachRow((row) => row.eachCell((cell) => {
        if (cell.type === ExcelJS.ValueType.Formula) formulas.push((cell.value as ExcelJS.CellFormulaValue).formula);
      }));
    }
    assert.ok(formulas.length >= 4);
    assert.equal(formulas.some((formula) => /HYPERLINK|unsafe\.example/i.test(formula)), false);
  });
});
