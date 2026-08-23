import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import type { CompanyOverview } from "../lib/overview";
import {
  addPresentationSlide,
  defaultPresentationConfig,
  duplicatePresentationSlide,
  migratePresentationConfig,
  movePresentationSlide,
  removePresentationSlide,
  resetPresentationSlide,
} from "../lib/presentation-config";
import {
  buildPresentationData,
  buildPresentationViewModel,
} from "../lib/presentation";
import {
  getPresentationPreferenceSnapshot,
  presentationPreferenceKeys,
  readPresentationPreferences,
  resetPresentationPreference,
  subscribeToPresentationPreferences,
  writePresentationPreference,
  type PresentationStorageLike,
} from "../lib/presentation-preferences";
import {
  evaluatePresentationReadiness,
  evaluateSlideFit,
} from "../lib/presentation-readiness";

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
      years: YEARS.map((year, index) => ({
        periodKey: String(year),
        fiscalYear: year,
        end: `${year}-12-31`,
        uses: { capex: 5 + index, buybacks: 2 + index, dividends: 1, acquisitions: null, debtIssued: 3, debtRepaid: 4 },
        revenue: 100 + index * 10,
        capexToRevenue: 0.05,
        capitalReturn: 3 + index,
        buybackYield: 0.004,
        capitalReturnYield: 0.006,
      })),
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
    signals: [],
  };
}

class MemoryStorage implements PresentationStorageLike {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

describe("presentation configuration", () => {
  it("provides the version-two research deck with a constrained valuation section", () => {
    const config = defaultPresentationConfig("aapl");
    assert.equal(config.version, 2);
    assert.equal(config.companyTicker, "AAPL");
    assert.deepEqual(config.slides.map(({ type }) => type), [
      "title",
      "companyOverview",
      "financialPerformance",
      "profitability",
      "freeCashFlow",
      "capitalAllocation",
      "shareCount",
      "valuationSummary",
      "comparableCompanies",
      "historicalValuation",
      "valuation",
      "dcfSensitivity",
    ]);
    assert.equal(config.slides.find(({ type }) => type === "comparableCompanies")?.enabled, false);
  });

  it("migrates version-one decks without inventing or discarding user slides", () => {
    const migrated = migratePresentationConfig({
      version: 1,
      title: "Saved Deck",
      slides: [{ id: "valuation-1", type: "valuation", enabled: true, title: "Valuation" }],
    }, "TEST");
    assert.equal(migrated.version, 2);
    assert.deepEqual(migrated.slides.map(({ type }) => type), ["valuation"]);
  });

  it("round-trips serialized user intent", () => {
    const config = defaultPresentationConfig("TEST");
    config.title = "Investment Committee";
    config.slides[2].enabled = false;
    assert.deepEqual(migratePresentationConfig(JSON.parse(JSON.stringify(config)), "TEST"), config);
  });

  it("drops unknown slide types and repairs duplicate IDs", () => {
    const migrated = migratePresentationConfig({
      version: 0,
      slides: [
        { id: "same", type: "title", enabled: true, title: "One" },
        { id: "same", type: "title", enabled: true, title: "Two" },
        { id: "bad", type: "unknown" },
      ],
    }, "TEST");
    assert.equal(migrated.slides.length, 2);
    assert.equal(new Set(migrated.slides.map(({ id }) => id)).size, 2);
  });

  it("falls back safely from a future schema", () => {
    assert.deepEqual(migratePresentationConfig({ version: 99, slides: [] }, "TEST"), defaultPresentationConfig("TEST"));
  });

  it("adds, duplicates, moves, removes, and resets slides deterministically", () => {
    let config = defaultPresentationConfig("TEST");
    config = addPresentationSlide(config, "valuation");
    const added = config.slides.at(-1)!;
    assert.equal(added.type, "valuation");
    config = duplicatePresentationSlide(config, added.id);
    const duplicate = config.slides.at(-1)!;
    assert.notEqual(duplicate.id, added.id);
    config = movePresentationSlide(config, duplicate.id, -1);
    assert.equal(config.slides.at(-2)?.id, duplicate.id);
    config = resetPresentationSlide(config, duplicate.id);
    assert.equal(config.slides.find(({ id }) => id === duplicate.id)?.title, "Valuation");
    config = removePresentationSlide(config, duplicate.id);
    assert.equal(config.slides.some(({ id }) => id === duplicate.id), false);
  });
});

describe("presentation financial view models", () => {
  it("passes canonical revenue into the financial slide", () => {
    const source = overview();
    source.history.revenue[4] = 149.123;
    const model = buildPresentationViewModel(buildPresentationData(source), defaultPresentationConfig("TEST"));
    const row = model.slides.find(({ type }) => type === "financialPerformance")!.table!.rows.find(({ key }) => key === "revenue")!;
    assert.equal(row.values.at(-1), 149.123);
  });

  it("preserves missing and known-zero free cash flow", () => {
    const source = overview();
    source.history.freeCashFlow = [18, 20, 21, null, 0];
    const slide = buildPresentationViewModel(buildPresentationData(source), defaultPresentationConfig("TEST")).slides.find(({ type }) => type === "freeCashFlow")!;
    const row = slide.table!.rows.find(({ key }) => key === "freeCashFlow")!;
    assert.equal(row.values.at(-2), null);
    assert.equal(row.values.at(-1), 0);
  });

  it("applies one configured historical period", () => {
    const config = defaultPresentationConfig("TEST");
    config.historicalPeriod = 3;
    const slide = buildPresentationViewModel(buildPresentationData(overview()), config).slides.find(({ type }) => type === "financialPerformance")!;
    assert.equal(slide.period.actual, 3);
    assert.deepEqual(slide.table!.periodLabels, ["FY2023", "FY2024", "FY2025"]);
  });

  it("switches share history between adjusted and as-filed bases", () => {
    const config = defaultPresentationConfig("TEST");
    config.shareBasis = "asReported";
    const slide = buildPresentationViewModel(buildPresentationData(overview()), config).slides.find(({ type }) => type === "shareCount")!;
    assert.deepEqual(slide.table!.rows[0].values, [10, 9.9, 9.8, 9.7, 9.6]);
    assert.equal(slide.shareCounts.basis, "asReported");
  });

  it("filters DCF presentation without mutating canonical scenarios", () => {
    const source = overview();
    const config = defaultPresentationConfig("TEST");
    config.valuationScenario = "base";
    const slide = buildPresentationViewModel(buildPresentationData(source), config).slides.find(({ type }) => type === "valuation")!;
    assert.deepEqual(slide.dcf?.scenarios.map(({ id }) => id), ["base"]);
    assert.deepEqual(source.valuation.dcf?.scenarios.map(({ id }) => id), ["bear", "base", "bull"]);
  });

  it("retains canonical capital allocation without filling missing acquisitions", () => {
    const slide = buildPresentationViewModel(buildPresentationData(overview()), defaultPresentationConfig("TEST")).slides.find(({ type }) => type === "capitalAllocation")!;
    const acquisitions = slide.table!.rows.find(({ key }) => key === "acquisitions");
    assert.equal(acquisitions, undefined);
    assert.equal(slide.table!.rows.find(({ key }) => key === "capex")!.values.at(-1), 9);
  });

  it("preserves bank exclusions and intentional DCF withholding", () => {
    const source = overview();
    source.market.enterpriseValue = null;
    source.market.enterpriseValueStatus = "Withheld for bank.";
    source.financial.netDebt = null;
    source.capitalStructure = { netDebtToEbitda: null, debtToEquity: null, status: "Withheld for bank." };
    source.valuation.enterpriseValueToRevenue = null;
    source.valuation.enterpriseValueToEbitda = null;
    source.valuation.dcf = null;
    source.valuation.dcfStatus = "Withheld for bank: generally inappropriate.";
    const slide = buildPresentationViewModel(buildPresentationData(source), defaultPresentationConfig("TEST")).slides.find(({ type }) => type === "valuation")!;
    assert.equal(slide.dcf, null);
    assert.match(slide.dcfStatus, /bank/i);
    assert.equal(slide.metrics.some(({ label }) => label.startsWith("EV")), false);
  });

  it("retains REIT disclosure and canonical aggregate debt", () => {
    const source = overview();
    source.financial.debt = 25_091_588_000;
    source.valuation.dcf = null;
    source.valuation.dcfStatus = "Withheld for reit: conventional DCF is limited.";
    const model = buildPresentationViewModel(buildPresentationData(source), defaultPresentationConfig("TEST"));
    assert.match(model.slides.find(({ type }) => type === "valuation")!.dcfStatus, /reit/i);
    assert.equal(model.slides.find(({ type }) => type === "companyOverview")!.metrics.some(({ value }) => value === 25_091_588_000), false);
    assert.equal(source.financial.debt, 25_091_588_000);
  });

  it("keeps unavailable selected metrics configured and communicates the gap", () => {
    const source = overview();
    source.profitability.returnOnInvestedCapital = null;
    const slide = buildPresentationViewModel(buildPresentationData(source), defaultPresentationConfig("TEST")).slides.find(({ type }) => type === "companyOverview")!;
    assert.equal((slide.config.type === "companyOverview" && slide.config.selectedMetrics.includes("returnOnInvestedCapital")), true);
    assert.equal(slide.metrics.some(({ label }) => label === "ROIC"), false);
    assert.match(slide.warnings.join(" "), /unavailable/i);
  });

  it("keeps mandatory source disclosure on every slide", () => {
    const model = buildPresentationViewModel(buildPresentationData(overview()), defaultPresentationConfig("TEST"));
    assert.equal(model.slides.every((slide) => slide.sourceDisclosure.some((line) => /SEC EDGAR\/XBRL/.test(line))), true);
  });
});

describe("presentation persistence and rendering contracts", () => {
  it("persists a global default and ticker override", () => {
    const storage = new MemoryStorage();
    const global = defaultPresentationConfig("TEST");
    global.title = "Global Deck";
    writePresentationPreference(storage, "TEST", "global", global);
    const company = structuredClone(global);
    company.title = "Company Deck";
    writePresentationPreference(storage, "TEST", "company", company);
    const snapshot = readPresentationPreferences(storage, "TEST");
    assert.equal(snapshot.global.title, "Global Deck");
    assert.equal(snapshot.effective.title, "Company Deck");
  });

  it("resets company persistence back to global inheritance", () => {
    const storage = new MemoryStorage();
    writePresentationPreference(storage, "TEST", "company", defaultPresentationConfig("TEST"));
    resetPresentationPreference(storage, "TEST", "company");
    assert.equal(readPresentationPreferences(storage, "TEST").companyOverride, null);
  });

  it("falls back from corrupt persisted JSON without crashing", () => {
    const storage = new MemoryStorage();
    storage.setItem(presentationPreferenceKeys("TEST").global, "{not-json");
    assert.deepEqual(
      readPresentationPreferences(storage, "TEST").effective,
      defaultPresentationConfig("TEST"),
    );
  });

  it("publishes a cross-tab storage update to subscribers", () => {
    const storage = new MemoryStorage();
    const target = new EventTarget();
    Object.defineProperty(target, "localStorage", { value: storage });
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", { configurable: true, value: target });
    try {
      const before = getPresentationPreferenceSnapshot("XTAB");
      assert.equal(before.effective.title, "Equity Research Presentation");
      let observed = before;
      const unsubscribe = subscribeToPresentationPreferences(() => {
        observed = getPresentationPreferenceSnapshot("XTAB");
      });
      const changed = defaultPresentationConfig("XTAB");
      changed.title = "Cross-tab Deck";
      writePresentationPreference(storage, "XTAB", "global", changed);
      target.dispatchEvent(new Event("storage"));
      unsubscribe();
      assert.equal(observed.effective.title, "Cross-tab Deck");
    } finally {
      if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
      else Reflect.deleteProperty(globalThis, "window");
    }
  });

  it("requires every chart and every slide to be ready", () => {
    const pending = evaluatePresentationReadiness([
      { id: "one", requiredCharts: 1, readyCharts: 1, fit: "fits" },
      { id: "two", requiredCharts: 2, readyCharts: 1, fit: "fits" },
    ]);
    assert.equal(pending.ready, false);
    const ready = evaluatePresentationReadiness([
      { id: "one", requiredCharts: 1, readyCharts: 1, fit: "fits" },
      { id: "two", requiredCharts: 0, readyCharts: 0, fit: "fits" },
    ]);
    assert.equal(ready.ready, true);
  });

  it("identifies the affected slide when content overflows", () => {
    assert.equal(evaluateSlideFit(100, 101, 100, 100).state, "fits");
    assert.equal(evaluateSlideFit(100, 103, 100, 100).state, "overflow");
    const status = evaluatePresentationReadiness([{ id: "valuation", requiredCharts: 0, readyCharts: 0, fit: "overflow" }]);
    assert.deepEqual(status.overflowSlides, ["valuation"]);
    assert.equal(status.ready, false);
  });

  it("defines one named widescreen page per slide and excludes builder chrome", () => {
    const root = process.cwd();
    const css = fs.readFileSync(path.join(root, "app", "globals.css"), "utf8");
    const document = fs.readFileSync(path.join(root, "components", "presentation", "PresentationDocument.tsx"), "utf8");
    assert.match(css, /@page presentation/);
    assert.match(css, /size:\s*13\.333in 7\.5in/);
    assert.match(css, /break-after:\s*page/);
    assert.match(css, /data-stage-enabled/);
    assert.match(document, /presentation-builder\/edit|presentation\/edit/);
    assert.match(document, /SlideFooter/);
    assert.match(document, /number === null \? "Excluded"/);
  });
});
