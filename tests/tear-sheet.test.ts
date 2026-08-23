import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import type { CompanyOverview } from "../lib/overview";
import {
  availableHistoricalPeriods,
  buildConfiguredTearSheetViewModel,
  buildTearSheetData,
  buildTearSheetViewModel,
} from "../lib/tear-sheet";
import {
  defaultTearSheetConfig,
  migrateTearSheetConfig,
  moveTearSheetSection,
} from "../lib/tear-sheet-config";
import {
  getTearSheetPreferenceSnapshot,
  readTearSheetPreferences,
  resetTearSheetPreference,
  subscribeToTearSheetPreferences,
  tearSheetPreferenceKeys,
  writeTearSheetPreference,
  type StorageLike,
} from "../lib/tear-sheet-preferences";
import { evaluatePageFit, evaluatePrintReadiness } from "../lib/tear-sheet-readiness";

const YEARS = [2021, 2022, 2023, 2024, 2025];

function overview(): CompanyOverview {
  const periods = YEARS.map((year) => ({
    key: String(year),
    fiscalYear: year,
    fiscalPeriod: "FY",
    end: `${year}-12-31`,
  }));
  return {
    profile: {
      cik: "0000000001",
      ticker: "TEST",
      name: "Test Company",
      exchange: "NYSE",
      sic: "3571",
      sicDescription: "Electronic Computers",
      fiscalYearEnd: "1231",
      stateOfIncorporation: "DE",
      businessAddress: { city: "Austin", stateOrCountry: "TX" },
    },
    latestPeriod: periods.at(-1)!,
    market: {
      price: 50,
      priceAsOf: "2026-01-02",
      priceSource: "Test Market Data",
      marketCap: 500,
      enterpriseValue: 540,
      enterpriseValueStatus: null,
      change1y: 0.2,
      range52Week: null,
    },
    financial: {
      revenue: 150,
      operatingEarningsLabel: "EBITDA",
      operatingEarnings: 45,
      netIncome: 20,
      operatingCashFlow: 30,
      freeCashFlow: 25,
      dilutedShares: 10,
      cashAndInvestments: 40,
      debt: 80,
      netDebt: 40,
      netDebtStatus: null,
      balanceSheetAsOf: "2025-12-31",
      debtAsOf: "2025-12-31",
    },
    growth: {
      revenueYoy: 0.1,
      revenue3yCagr: 0.08,
      revenue5yCagr: 0.07,
      epsYoy: 0.12,
      freeCashFlowYoy: 0.15,
      dilutedSharesYoy: -0.01,
    },
    profitability: {
      grossMargin: 0.6,
      ebitdaMargin: 0.3,
      operatingMargin: 0.25,
      netMargin: 0.13,
      freeCashFlowMargin: 0.17,
      returnOnEquity: 0.2,
      returnOnAssets: 0.1,
      returnOnInvestedCapital: 0.18,
    },
    capitalStructure: { netDebtToEbitda: 0.9, debtToEquity: 0.4, status: null },
    valuation: {
      priceToEarnings: 25,
      enterpriseValueToRevenue: 3.6,
      enterpriseValueToEbitda: 12,
      priceToFreeCashFlow: 20,
      freeCashFlowYield: 0.05,
      dcf: {
        impliedSharePrice: 55,
        upside: 0.1,
        wacc: 0.09,
        terminalGrowth: 0.025,
        terminalValueShare: 0.7,
        fallbackDrivers: [],
        warningCount: 0,
        scenarios: [
          { id: "bear", label: "Bear", impliedSharePrice: 40, upside: -0.2 },
          { id: "base", label: "Base", impliedSharePrice: 55, upside: 0.1 },
          { id: "bull", label: "Bull", impliedSharePrice: 70, upside: 0.4 },
        ],
      },
      dcfStatus: "Illustrative base case.",
    },
    capitalAllocation: {
      years: [{
        periodKey: "2025",
        fiscalYear: 2025,
        end: "2025-12-31",
        uses: { capex: 5, buybacks: 2, dividends: 1, acquisitions: null, debtIssued: 3, debtRepaid: 4 },
        revenue: 150,
        capexToRevenue: 0.033,
        capitalReturn: 3,
        buybackYield: 0.004,
        capitalReturnYield: 0.006,
      }],
      marketCap: 500,
      marketCapAsOf: "2026-01-02",
      unreported: [],
    },
    shareCounts: {
      years: YEARS.map((year, index) => ({
        periodKey: String(year),
        fiscalYear: year,
        end: `${year}-12-31`,
        reported: { sharesBasic: 10 - index * 0.1, sharesDiluted: 10 - index * 0.1, sharesOutstanding: 10 - index * 0.1 },
        adjusted: { sharesBasic: 100 - index, sharesDiluted: 100 - index, sharesOutstanding: 100 - index },
        splitFactor: 10,
      })),
      changes: [
        { years: 1, change: -0.01, from: 97, to: 96 },
        { years: 3, change: -0.03, from: 99, to: 96 },
        { years: 5, change: null, from: null, to: 96 },
      ],
      reportedChanges: [
        { years: 1, change: 9.6 / 9.7 - 1, from: 9.7, to: 9.6 },
        { years: 3, change: 9.6 / 9.9 - 1, from: 9.9, to: 9.6 },
        { years: 5, change: null, from: null, to: 9.6 },
      ],
      splitAdjusted: true,
      splitsKnown: true,
    },
    history: {
      periods,
      revenue: [100, 110, 120, 135, 150],
      revenueGrowth: [null, 0.1, 0.091, 0.125, 0.111],
      operatingIncome: [20, 22, 24, 30, 37.5],
      operatingCashFlow: [22, 24, 26, 28, 30],
      netIncome: [12, 13, 15, 18, 20],
      freeCashFlow: [18, 20, 21, 23, 25],
      dilutedEps: [1, 1.1, 1.3, 1.7, 2],
      dilutedEpsReported: [10, 11, 13, 17, 20],
      grossMargin: [0.55, 0.56, 0.58, 0.59, 0.6],
      operatingMargin: [0.2, 0.2, 0.2, 0.22, 0.25],
      netMargin: [0.12, 0.118, 0.125, 0.133, 0.133],
      freeCashFlowMargin: [0.18, 0.182, 0.175, 0.17, 0.167],
      dilutedShares: [100, 99, 98, 97, 96],
      dilutedSharesReported: [10, 9.9, 9.8, 9.7, 9.6],
    },
    signals: [{
      id: "revenue",
      title: "Revenue growth held steady",
      detail: "YoY growth remained near 11%.",
      basis: "Canonical revenue growth.",
      direction: "neutral",
    }],
  };
}

describe("tear sheet view model", () => {
  it("selects canonical Overview history without recalculating it", () => {
    const source = overview();
    source.history.revenue[4] = 149.123;
    const model = buildTearSheetViewModel(source);
    assert.equal(model.financial.rows.find((row) => row.key === "revenue")!.values.at(-1), 149.123);
    assert.deepEqual(model.charts.find((chart) => chart.id === "financialPerformance")!.series[0].values, source.history.revenue);
  });

  it("preserves missing and known-zero values distinctly", () => {
    const source = overview();
    source.history.freeCashFlow = [18, 20, 21, null, 0];
    const row = buildTearSheetViewModel(source).financial.rows.find((item) => item.key === "freeCashFlow")!;
    assert.equal(row.values.at(-2), null);
    assert.equal(row.values.at(-1), 0);
  });

  it("uses split-adjusted diluted EPS and weighted-average shares", () => {
    const source = overview();
    const model = buildTearSheetViewModel(source);
    assert.deepEqual(model.financial.rows.find((row) => row.key === "dilutedEps")!.values, source.history.dilutedEps);
    assert.equal(model.shareCounts.latestDiluted, source.shareCounts.years.at(-1)!.adjusted.sharesDiluted);
    assert.equal(model.shareCounts.splitAdjusted, true);
  });

  it("passes canonical net debt through unchanged", () => {
    const source = overview();
    source.financial.netDebt = -123.45;
    const capital = buildTearSheetViewModel(source).keyMetrics.find((group) => group.title === "Capital Structure")!;
    assert.equal(capital.values.find((item) => item.label === "Net Debt / (Cash)")!.value, -123.45);
  });

  it("inherits bank exclusions and DCF withholding", () => {
    const source = overview();
    source.market.enterpriseValue = null;
    source.market.enterpriseValueStatus = "Withheld for bank.";
    source.financial.netDebt = null;
    source.capitalStructure = { netDebtToEbitda: null, debtToEquity: null, status: "Withheld for bank." };
    source.valuation.enterpriseValueToRevenue = null;
    source.valuation.enterpriseValueToEbitda = null;
    source.valuation.dcf = null;
    source.valuation.dcfStatus = "Withheld for bank: generally inappropriate.";
    const model = buildTearSheetViewModel(source);
    assert.equal(model.dcf, null);
    assert.match(model.dcfStatus, /bank/i);
    assert.equal(model.keyMetrics.find((group) => group.title === "Valuation")!.values.some((item) => item.label.startsWith("EV")), false);
  });

  it("inherits REIT disclosure while retaining canonical aggregate debt", () => {
    const source = overview();
    source.financial.debt = 25_091_588_000;
    source.valuation.dcf = null;
    source.valuation.dcfStatus = "Withheld for reit: a standard unlevered DCF is a use-with-caution method.";
    const model = buildTearSheetViewModel(source);
    assert.match(model.dcfStatus, /reit/i);
    assert.equal(model.keyMetrics.find((group) => group.title === "Capital Structure")!.values.find((item) => item.label === "Debt")!.value, 25_091_588_000);
  });

  it("reuses existing DCF scenario results", () => {
    const source = overview();
    const model = buildTearSheetViewModel(source);
    assert.strictEqual(model.dcf, source.valuation.dcf);
    assert.deepEqual(model.dcf!.scenarios.map((scenario) => scenario.impliedSharePrice), [40, 55, 70]);
  });

  it("reuses the canonical capital-allocation year", () => {
    const source = overview();
    const model = buildTearSheetViewModel(source);
    assert.strictEqual(model.capitalAllocation, source.capitalAllocation.years.at(-1));
    assert.equal(model.capitalAllocation!.uses.acquisitions, null);
  });

  it("provides compact source and split disclosures", () => {
    const disclosure = buildTearSheetViewModel(overview()).sourceDisclosure.join(" ");
    assert.match(disclosure, /SEC EDGAR\/XBRL/);
    assert.match(disclosure, /canonical resolved financial data/);
    assert.match(disclosure, /stock splits/);
  });
});

describe("tear sheet print contract", () => {
  it("defines a print document, adaptive paper rules, and hidden application chrome", () => {
    const root = process.cwd();
    const css = fs.readFileSync(path.join(root, "app", "globals.css"), "utf8");
    const component = fs.readFileSync(path.join(root, "components", "tear-sheet", "TearSheetDocument.tsx"), "utf8");
    const actions = fs.readFileSync(path.join(root, "components", "tear-sheet", "TearSheetActions.tsx"), "utf8");
    assert.match(css, /@media print/);
    assert.match(css, /\.app-chrome[\s\S]*display:\s*none/);
    assert.match(css, /\.tear-sheet-paper[\s\S]*print-color-adjust:\s*exact/);
    assert.match(component, /data-print-document="tear-sheet"/);
    assert.match(actions, /Print \/ Save PDF/);
  });
});

class MemoryStorage implements StorageLike {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

describe("tear sheet configuration", () => {
  it("reproduces the validated static model from the version-one default", () => {
    const source = overview();
    assert.deepEqual(
      buildConfiguredTearSheetViewModel(buildTearSheetData(source), defaultTearSheetConfig()),
      buildTearSheetViewModel(source),
    );
  });

  it("hides a section without discarding its configuration", () => {
    const config = defaultTearSheetConfig();
    config.sections.find((section) => section.id === "financialSummary")!.enabled = false;
    const model = buildConfiguredTearSheetViewModel(buildTearSheetData(overview()), config);
    assert.equal(model.enabledSections.includes("financialSummary"), false);
    assert.equal(model.financial.rows.length, 9);
  });

  it("moves sections in a deterministic ordered list", () => {
    const config = defaultTearSheetConfig();
    const moved = moveTearSheetSection(config, "keyMetrics", -1);
    assert.deepEqual(moved.sections.slice(0, 3).map((section) => section.id), [
      "companyProfile", "keyMetrics", "financialSummary",
    ]);
    assert.deepEqual(config.sections.slice(0, 3).map((section) => section.id), [
      "companyProfile", "financialSummary", "keyMetrics",
    ]);
  });

  it("selects only approved financial-summary metrics", () => {
    const config = defaultTearSheetConfig();
    config.selectedMetrics.financialSummary = ["revenue", "freeCashFlow"];
    const model = buildConfiguredTearSheetViewModel(buildTearSheetData(overview()), config);
    assert.deepEqual(model.financial.rows.map((row) => row.key), ["revenue", "freeCashFlow"]);
  });

  it("selects zero to four registered charts in configured order", () => {
    const config = defaultTearSheetConfig();
    config.selectedCharts = ["shareCount", "revenue", "freeCashFlow", "margins"];
    const model = buildConfiguredTearSheetViewModel(buildTearSheetData(overview()), config);
    assert.deepEqual(model.charts.map((chart) => chart.id), config.selectedCharts);
    config.selectedCharts = [];
    assert.equal(buildConfiguredTearSheetViewModel(buildTearSheetData(overview()), config).charts.length, 0);
  });

  it("uses one configured historical window for the table and charts", () => {
    const config = defaultTearSheetConfig();
    config.historicalPeriod = 3;
    const model = buildConfiguredTearSheetViewModel(buildTearSheetData(overview()), config);
    assert.equal(model.financial.periodKeys.length, 3);
    assert.ok(model.charts.every((chart) => chart.categories.length === 3));
  });

  it("reports a shortened window rather than inventing ten-year history", () => {
    const config = defaultTearSheetConfig();
    config.historicalPeriod = 10;
    const model = buildConfiguredTearSheetViewModel(buildTearSheetData(overview()), config);
    assert.equal(model.period.actual, 5);
    assert.match(model.period.notice!, /10Y requested; 5 fiscal years/);
    assert.deepEqual(availableHistoricalPeriods(buildTearSheetData(overview()), defaultTearSheetConfig()), [3, 5]);
  });

  it("changes DCF presentation without changing canonical scenarios", () => {
    const source = overview();
    const config = defaultTearSheetConfig();
    config.valuationScenario = "base";
    const model = buildConfiguredTearSheetViewModel(buildTearSheetData(source), config);
    assert.deepEqual(model.dcf!.scenarios.map((scenario) => scenario.id), ["base"]);
    assert.equal(source.valuation.dcf!.scenarios.length, 3);
  });

  it("switches EPS, diluted shares, and change windows to the reported basis", () => {
    const source = overview();
    const config = defaultTearSheetConfig();
    config.shareBasis = "asReported";
    const model = buildConfiguredTearSheetViewModel(buildTearSheetData(source), config);
    assert.deepEqual(model.financial.rows.find((row) => row.key === "epsDiluted")!.values, source.history.dilutedEpsReported);
    assert.equal(model.shareCounts.latestDiluted, 9.6);
    assert.strictEqual(model.shareCounts.changes, source.shareCounts.reportedChanges);
  });

  it("keeps unavailable issuer metrics selected while omitting their values", () => {
    const source = overview();
    source.valuation.enterpriseValueToEbitda = null;
    const config = defaultTearSheetConfig();
    const model = buildConfiguredTearSheetViewModel(buildTearSheetData(source), config);
    assert.ok(model.config.selectedMetrics.valuation.includes("enterpriseValueToEbitda"));
    assert.equal(model.keyMetrics.find((group) => group.id === "valuation")!.values.some((value) => value.label === "EV / EBITDA"), false);
    assert.ok(model.warnings.some((warning) => /Valuation/.test(warning)));
  });

  it("preserves bank and REIT restrictions under custom selections", () => {
    const bank = overview();
    bank.valuation.enterpriseValueToRevenue = null;
    bank.valuation.enterpriseValueToEbitda = null;
    bank.valuation.dcf = null;
    bank.valuation.dcfStatus = "Withheld for bank: generally inappropriate.";
    const bankModel = buildConfiguredTearSheetViewModel(buildTearSheetData(bank), defaultTearSheetConfig());
    assert.equal(bankModel.dcf, null);
    assert.equal(bankModel.keyMetrics.find((group) => group.id === "valuation")!.values.some((value) => value.label.startsWith("EV")), false);

    const reit = overview();
    reit.financial.debt = 25_091_588_000;
    reit.valuation.dcf = null;
    reit.valuation.dcfStatus = "Withheld for reit: use with caution.";
    const reitModel = buildConfiguredTearSheetViewModel(buildTearSheetData(reit), defaultTearSheetConfig());
    assert.equal(reitModel.dcf, null);
    assert.equal(reitModel.keyMetrics.find((group) => group.id === "capitalStructure")!.values.find((value) => value.label === "Debt")!.value, 25_091_588_000);
  });

  it("persists a global default and an optional company override", () => {
    const storage = new MemoryStorage();
    const global = defaultTearSheetConfig();
    global.density = "standard";
    writeTearSheetPreference(storage, "AAPL", "global", global);
    assert.equal(readTearSheetPreferences(storage, "AAPL").effective.density, "standard");

    const company = defaultTearSheetConfig();
    company.historicalPeriod = 3;
    writeTearSheetPreference(storage, "AAPL", "company", company);
    assert.equal(readTearSheetPreferences(storage, "AAPL").effective.historicalPeriod, 3);
    resetTearSheetPreference(storage, "AAPL", "company");
    assert.equal(readTearSheetPreferences(storage, "AAPL").effective.density, "standard");
  });

  it("resets the global preference to the validated default", () => {
    const storage = new MemoryStorage();
    const changed = defaultTearSheetConfig();
    changed.selectedCharts = [];
    writeTearSheetPreference(storage, "AAPL", "global", changed);
    resetTearSheetPreference(storage, "AAPL", "global");
    assert.deepEqual(readTearSheetPreferences(storage, "AAPL").global, defaultTearSheetConfig());
  });

  it("falls back from corrupt persisted JSON without crashing", () => {
    const storage = new MemoryStorage();
    storage.setItem(tearSheetPreferenceKeys("AAPL").global, "{not-json");
    assert.deepEqual(readTearSheetPreferences(storage, "AAPL").effective, defaultTearSheetConfig());
  });

  it("publishes a cross-tab storage update to subscribers", () => {
    const storage = new MemoryStorage();
    const target = new EventTarget();
    Object.defineProperty(target, "localStorage", { value: storage });
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", { configurable: true, value: target });
    try {
      const before = getTearSheetPreferenceSnapshot("XTAB");
      assert.equal(before.effective.historicalPeriod, 5);
      let observed = before;
      const unsubscribe = subscribeToTearSheetPreferences(() => {
        observed = getTearSheetPreferenceSnapshot("XTAB");
      });
      const changed = defaultTearSheetConfig();
      changed.historicalPeriod = 3;
      writeTearSheetPreference(storage, "XTAB", "global", changed);
      target.dispatchEvent(new Event("storage"));
      unsubscribe();
      assert.equal(observed.effective.historicalPeriod, 3);
    } finally {
      if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
      else Reflect.deleteProperty(globalThis, "window");
    }
  });

  it("migrates stale partial configuration and removes unknown IDs", () => {
    const migrated = migrateTearSheetConfig({
      version: 0,
      period: 3,
      charts: ["revenue", "unknown", "margins", "freeCashFlow", "shareCount", "capitalAllocation"],
      sections: [{ id: "historicalCharts", enabled: false }, { id: "unknown", enabled: true }],
      selectedMetrics: { financialSummary: ["revenue", "rawXbrlField"] },
    });
    assert.equal(migrated.version, 1);
    assert.equal(migrated.historicalPeriod, 3);
    assert.deepEqual(migrated.selectedCharts, ["revenue", "margins", "freeCashFlow", "shareCount"]);
    assert.deepEqual(migrated.selectedMetrics.financialSummary, ["revenue"]);
    assert.equal(migrated.sections.length, 8);
  });

  it("falls back safely from an unknown future version", () => {
    assert.deepEqual(migrateTearSheetConfig({ version: 99, selectedCharts: [] }), defaultTearSheetConfig());
  });

  it("requires every selected chart to finish before printing", () => {
    assert.equal(evaluatePrintReadiness(2, 1).ready, false);
    assert.equal(evaluatePrintReadiness(2, 2).ready, true);
    assert.equal(evaluatePrintReadiness(0, 0).ready, true);
  });

  it("classifies rendered page overflow without shrinking content", () => {
    assert.equal(evaluatePageFit(950, 1000).state, "fits");
    const overflow = evaluatePageFit(1080, 1000);
    assert.equal(overflow.state, "overflow");
    assert.equal(overflow.overflowBy, 80);
  });

  it("keeps source disclosure mandatory in compact mode", () => {
    const config = defaultTearSheetConfig();
    config.sourceDetail = "compact";
    const model = buildConfiguredTearSheetViewModel(buildTearSheetData(overview()), config);
    assert.equal(model.sourceDisclosure.length, 2);
    assert.match(model.sourceDisclosure.join(" "), /SEC EDGAR\/XBRL/);
  });
});
