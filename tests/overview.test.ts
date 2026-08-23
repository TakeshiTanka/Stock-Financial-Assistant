import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { latestBalanceSheet } from "../lib/balance-sheet";
import type { CompanyData } from "../lib/company-data";
import { METRIC_BY_KEY, computeMetricSeries, shareBasisOf } from "../lib/metrics";
import {
  buildCompanyOverview,
  buildResearchSignals,
  buildTradingMultiples,
  trailingPriceRange,
} from "../lib/overview";
import { buildDefaultPresentationViewModel } from "../lib/presentation";
import { buildSeriesCatalog } from "../lib/studio-data";
import { buildTearSheetViewModel } from "../lib/tear-sheet";
import type { FactTable, Financials, PriceHistory } from "../lib/types";
import { buildAnchor, buildHistory, buildWaccInputs } from "../lib/valuation/inputs";

describe("overview market data", () => {
  it("anchors the 52-week range to the latest observation", () => {
    const range = trailingPriceRange({
      asOf: "2025-12-31",
      points: [
        { date: "2024-12-01", close: 2 },
        { date: "2025-01-01", close: 8 },
        { date: "2025-06-01", close: 4 },
        { date: "2025-12-31", close: 12 },
      ],
    });

    assert.deepEqual(range, {
      low: 4,
      high: 12,
      start: "2025-01-01",
      end: "2025-12-31",
    });
  });

  it("withholds every multiple whose denominator is zero, negative, or missing", () => {
    assert.deepEqual(
      buildTradingMultiples({
        marketCap: 1_000,
        enterpriseValue: 1_200,
        revenue: 100,
        ebitda: 50,
        netIncome: 25,
        freeCashFlow: 20,
      }),
      {
        priceToEarnings: 40,
        enterpriseValueToRevenue: 12,
        enterpriseValueToEbitda: 24,
        priceToFreeCashFlow: 50,
        freeCashFlowYield: 0.02,
      },
    );

    assert.deepEqual(
      buildTradingMultiples({
        marketCap: 1_000,
        enterpriseValue: 1_200,
        revenue: 0,
        ebitda: -5,
        netIncome: null,
        freeCashFlow: -10,
      }),
      {
        priceToEarnings: null,
        enterpriseValueToRevenue: null,
        enterpriseValueToEbitda: null,
        priceToFreeCashFlow: null,
        freeCashFlowYield: null,
      },
    );
  });
});

describe("deterministic research signals", () => {
  it("explains acceleration, contraction, dilution, conversion, leverage, and returns", () => {
    const signals = buildResearchSignals({
      revenueGrowth: [0.06, 0.11],
      operatingMargin: [0.24, 0.22],
      shareCountChange: 0.03,
      buybacks: 500,
      fcfConversion: 1.2,
      netDebt: [100, -20],
      capitalReturn: [100, 125],
    });

    assert.deepEqual(
      signals.map((signal) => [signal.id, signal.title, signal.direction]),
      [
        ["revenue", "Revenue growth accelerated", "improving"],
        ["margin", "Operating margin contracted", "deteriorating"],
        ["shares", "Buybacks did not offset dilution", "deteriorating"],
        ["fcfConversion", "Free cash flow exceeded earnings", "improving"],
        ["leverage", "Balance sheet moved to net cash", "improving"],
        ["capitalReturn", "Capital returns increased", "improving"],
      ],
    );
    for (const signal of signals) {
      assert.match(signal.detail, /\d/);
      assert.ok(signal.basis.length > 20);
    }
  });

  it("does not infer a signal from missing adjacent periods", () => {
    const signals = buildResearchSignals({
      revenueGrowth: [0.1, null],
      operatingMargin: [null, 0.2],
      shareCountChange: null,
      buybacks: null,
      fcfConversion: null,
      netDebt: [100, null],
      capitalReturn: [100, null],
    });
    assert.deepEqual(signals, []);
  });
});

const YEARS = [2020, 2021, 2022, 2023, 2024, 2025];
const fact = (value: number) => ({ value, tag: "TestConcept" });
const row = (values: Array<number | null>) =>
  Object.fromEntries(
    YEARS.flatMap((year, index) =>
      values[index] === null ? [] : [[String(year), fact(values[index]!)]],
    ),
  );

function overviewData(): CompanyData {
  const facts: FactTable = {
    revenue: row([100, 110, 121, 133.1, 146.41, 161.051]),
    grossProfit: row([50, 55, 60.5, 66.55, 73.205, 80.5255]),
    operatingIncome: row([20, 22, 24.2, 26.62, 29.282, 32.2102]),
    depreciationAmortization: row([5, 5, 5, 5, 5, 5]),
    pretaxIncome: row([18, 20, 22, 24, 26, 28]),
    incomeTaxExpense: row([3.78, 4.2, 4.62, 5.04, 5.46, 5.88]),
    netIncome: row([14, 15, 16, 17, 18, 20]),
    epsDiluted: row([1.4, 1.5, 1.6, 1.7, 1.8, 2]),
    sharesDiluted: row([10, 10, 10, 10, 10, 10]),
    sharesOutstanding: row([10, 10, 10, 10, 10, 10]),
    operatingCashFlow: row([20, 22, 24, 26, 28, 30]),
    capex: row([5, 5, 5, 5, 5, null]),
    cashAndEquivalents: row([10, 10, 10, 10, 10, 10]),
    totalAssets: row([100, 105, 110, 115, 120, 125]),
    totalLiabilities: row([40, 42, 44, 46, 48, 50]),
    totalEquity: row([60, 63, 66, 69, 72, 75]),
    buybacks: row([1, 1, 1, 1, 1, 1]),
    dividendsPaid: row([1, 1, 1, 1, 1, 1]),
  };
  const financials: Financials = {
    profile: {
      cik: "0000000001",
      ticker: "TEST",
      name: "Test Company",
      sic: "3571",
    },
    annual: YEARS.map((year) => ({
      key: String(year),
      fiscalYear: year,
      fiscalPeriod: "FY",
      end: `${year}-12-31`,
    })),
    quarterly: [],
    facts,
    fetchedAt: "2026-01-01T00:00:00Z",
  };
  const prices: PriceHistory = {
    ticker: "TEST",
    points: [
      { date: "2025-01-02", close: 8 },
      { date: "2025-06-01", close: 12 },
      { date: "2025-12-31", close: 10 },
    ],
    latest: 10,
    asOf: "2025-12-31",
    change1y: 0.25,
    splits: [],
    source: "Test prices",
    fetchedAt: "2026-01-01T00:00:00Z",
  };

  return {
    financials,
    prices,
    marketCap: 1_000,
    enterpriseValue: 990,
    latestAnnual: "2025",
    balanceSheet: latestBalanceSheet(financials),
  };
}

describe("company overview composition", () => {
  it("uses exact fiscal windows and preserves missing free cash flow", () => {
    const overview = buildCompanyOverview(overviewData());

    assert.ok(Math.abs(overview.growth.revenue3yCagr! - 0.1) < 1e-12);
    assert.ok(Math.abs(overview.growth.revenue5yCagr! - 0.1) < 1e-12);
    assert.equal(overview.financial.freeCashFlow, null);
    assert.equal(overview.growth.freeCashFlowYoy, null);
    assert.equal(overview.valuation.priceToFreeCashFlow, null);
    assert.equal(overview.financial.operatingEarningsLabel, "EBITDA");
    assert.equal(overview.financial.operatingEarnings, 37.2102);
  });

  it("does not label a shorter span as a five-year CAGR", () => {
    const data = overviewData();
    delete data.financials.facts.revenue?.["2020"];
    const overview = buildCompanyOverview(data);
    assert.equal(overview.growth.revenue5yCagr, null);
    assert.ok(overview.growth.revenue3yCagr !== null);
  });

  it("composes profitability, leverage, valuation, shares, and allocation from canonical engines", () => {
    const data = overviewData();
    data.financials.facts.capex!["2025"] = fact(5);
    const overview = buildCompanyOverview(data);

    assert.equal(overview.financial.dilutedShares, 10);
    assert.equal(overview.growth.dilutedSharesYoy, 0);
    assert.ok(Math.abs(overview.profitability.ebitdaMargin! - 37.2102 / 161.051) < 1e-12);
    assert.ok(Math.abs(overview.profitability.freeCashFlowMargin! - 25 / 161.051) < 1e-12);
    assert.ok(Math.abs(overview.capitalStructure.netDebtToEbitda! - -10 / 37.2102) < 1e-12);
    assert.equal(overview.capitalStructure.debtToEquity, 0);
    assert.equal(overview.valuation.freeCashFlowYield, 0.025);

    const latestAllocation = overview.capitalAllocation.years.at(-1)!;
    assert.ok(Math.abs(latestAllocation.capexToRevenue! - 5 / 161.051) < 1e-12);
    assert.equal(latestAllocation.buybackYield, 0.001);
    assert.equal(latestAllocation.capitalReturnYield, 0.002);
  });

  it("aligns net debt and EBITDA to the same fiscal year", () => {
    const data = overviewData();
    assert.ok(data.balanceSheet);
    data.balanceSheet = {
      ...data.balanceSheet,
      asOf: "2026-06-30",
      netDebt: -100,
    };

    const overview = buildCompanyOverview(data);
    assert.equal(overview.financial.netDebt, -100, "snapshot should retain the latest balance sheet");
    assert.ok(
      Math.abs(overview.capitalStructure.netDebtToEbitda! - -10 / 37.2102) < 1e-12,
      "the ratio must use FY2025 debt with FY2025 EBITDA",
    );
  });

  it("keeps a reported zero distinct from missing in the overview summary", () => {
    const data = overviewData();
    data.financials.facts.capex!["2025"] = fact(0);
    data.financials.facts.buybacks!["2025"] = fact(0);
    const overview = buildCompanyOverview(data);
    const latestAllocation = overview.capitalAllocation.years.at(-1)!;

    assert.equal(overview.financial.freeCashFlow, 30);
    assert.equal(latestAllocation.capexToRevenue, 0);
    assert.equal(latestAllocation.buybackYield, 0);
    assert.equal(latestAllocation.uses.acquisitions, null);
  });

  it("withholds a capital-return trend when either compared year is partial", () => {
    const data = overviewData();
    delete data.financials.facts.buybacks?.["2024"];
    const overview = buildCompanyOverview(data);
    assert.equal(
      overview.signals.some((signal) => signal.id === "capitalReturn"),
      false,
    );
  });

  it("withholds enterprise analysis for banks while preserving valid equity metrics", () => {
    const data = overviewData();
    data.financials.profile.sic = "6021";
    data.financials.profile.sicDescription = "National Commercial Banks";
    const overview = buildCompanyOverview(data);

    assert.equal(overview.market.enterpriseValue, null);
    assert.match(overview.market.enterpriseValueStatus!, /withheld for bank/i);
    assert.equal(overview.financial.netDebt, null);
    assert.equal(overview.capitalStructure.netDebtToEbitda, null);
    assert.equal(overview.capitalStructure.debtToEquity, null);
    assert.equal(overview.valuation.enterpriseValueToRevenue, null);
    assert.equal(overview.valuation.enterpriseValueToEbitda, null);
    assert.equal(overview.valuation.freeCashFlowYield, null);
    assert.equal(overview.valuation.priceToEarnings, 50);
    assert.equal(overview.valuation.dcf, null);
    assert.equal(overview.signals.some((signal) => signal.id === "leverage"), false);
  });

  it("withholds a non-positive DCF equity value from the headline valuation", () => {
    const data = overviewData();
    assert.ok(data.balanceSheet);
    data.balanceSheet = {
      ...data.balanceSheet,
      totalDebt: 1_000_000,
      netDebt: 999_990,
      debtStatus: "reported",
    };

    const overview = buildCompanyOverview(data);
    assert.equal(overview.valuation.dcf, null);
    assert.match(overview.valuation.dcfStatus, /does not support a positive equity value/i);
  });

  it("does not strip provenance metadata from canonical facts", () => {
    const data = overviewData();
    const sourceFact = {
      value: 161.051,
      tag: "RevenueFromContractWithCustomerExcludingAssessedTax",
      accession: "0000000001-25-000001",
      form: "10-K",
      filed: "2026-02-01",
      start: "2025-01-01",
      end: "2025-12-31",
    };
    data.financials.facts.revenue!["2025"] = sourceFact;

    const overview = buildCompanyOverview(data);
    assert.equal(overview.financial.revenue, sourceFact.value);
    assert.strictEqual(data.financials.facts.revenue!["2025"], sourceFact);
    assert.equal(data.financials.facts.revenue!["2025"].accession, sourceFact.accession);
  });

  it("uses canonical aggregate opening debt and preserves a reported zero in WACC inputs", () => {
    const data = overviewData();
    data.financials.facts.totalDebt = row([null, null, null, null, 0, 100_000_000]);
    data.financials.facts.interestExpense = row([null, null, null, null, null, 5_000_000]);
    assert.ok(data.balanceSheet);
    data.balanceSheet = { ...data.balanceSheet, totalDebt: 100_000_000 };

    const inputs = buildWaccInputs(data);
    assert.equal(inputs.debtValue.value, 100_000_000);
    assert.equal(inputs.preTaxCostOfDebt.value, 0.1);
  });

  it("does not reconstruct historical UFCF from a missing working-capital change", () => {
    const history = buildHistory(overviewData().financials, 2);
    assert.equal(history.at(-1)?.changeInNwc, null);
    assert.equal(history.at(-1)?.ufcf, null);
  });

  it("delivers identical canonical values to every applicable research surface", () => {
    const data = overviewData();
    data.financials.facts.capex!["2025"] = fact(5);
    const overview = buildCompanyOverview(data);
    const tearSheet = buildTearSheetViewModel(overview);
    const presentation = buildDefaultPresentationViewModel(overview);
    const catalog = buildSeriesCatalog(
      data.financials,
      data.prices?.splits ?? null,
      data.marketCap,
    );
    const basis = shareBasisOf(data.financials, data.prices?.splits ?? null);
    const periodKeys = data.financials.annual.map(({ key }) => key);
    const latestFact = (key: keyof FactTable) =>
      data.financials.facts[key]?.[periodKeys.at(-1)!]?.value ?? null;
    const latestMetric = (key: string) =>
      computeMetricSeries(METRIC_BY_KEY.get(key)!, data.financials.facts, periodKeys, basis).at(-1) ?? null;
    const latestCatalog = (key: string) =>
      catalog.entries.find((entry) => entry.key === key)?.annual.at(-1) ?? null;
    const tearRow = (key: string) =>
      tearSheet.financial.rows.find((row) => row.key === key)?.values.at(-1) ?? null;
    const slide = (type: string) => presentation.slides.find((item) => item.type === type)!;
    const slideRow = (type: string, key: string) =>
      slide(type).table?.rows.find((row) => row.key === key)?.values.at(-1) ?? null;
    const slideMetric = (type: string, label: string) =>
      slide(type).metrics.find((metric) => metric.label === label)?.value ?? null;

    assert.equal(overview.financial.revenue, latestFact("revenue"));
    assert.equal(latestCatalog("item:revenue"), overview.financial.revenue);
    assert.equal(tearRow("revenue"), overview.financial.revenue);
    assert.equal(slideRow("financialPerformance", "revenue"), overview.financial.revenue);

    assert.equal(overview.financial.netIncome, latestFact("netIncome"));
    assert.equal(latestCatalog("item:netIncome"), overview.financial.netIncome);
    assert.equal(tearRow("netIncome"), overview.financial.netIncome);
    assert.equal(slideRow("financialPerformance", "netIncome"), overview.financial.netIncome);

    assert.equal(overview.financial.freeCashFlow, latestMetric("freeCashFlow"));
    assert.equal(latestCatalog("metric:freeCashFlow"), overview.financial.freeCashFlow);
    assert.equal(tearRow("freeCashFlow"), overview.financial.freeCashFlow);
    assert.equal(slideRow("freeCashFlow", "freeCashFlow"), overview.financial.freeCashFlow);

    assert.equal(overview.profitability.operatingMargin, latestMetric("operatingMargin"));
    assert.equal(latestCatalog("metric:operatingMargin"), overview.profitability.operatingMargin);
    assert.equal(tearRow("operatingMargin"), overview.profitability.operatingMargin);
    assert.equal(slideMetric("profitability", "Operating Margin"), overview.profitability.operatingMargin);

    assert.equal(overview.financial.netDebt, latestMetric("netDebt"));
    assert.equal(latestCatalog("metric:netDebt"), overview.financial.netDebt);
    assert.equal(buildAnchor(data).netDebt, overview.financial.netDebt);

    assert.equal(overview.financial.dilutedShares, latestFact("sharesDiluted"));
    assert.equal(latestCatalog("item:sharesDiluted"), overview.financial.dilutedShares);
    assert.equal(tearSheet.shareCounts.latestDiluted, overview.financial.dilutedShares);
    assert.equal(slideMetric("shareCount", "Diluted Weighted Average"), overview.financial.dilutedShares);

    assert.equal(overview.growth.revenueYoy, latestMetric("revenueGrowth"));
    assert.equal(latestCatalog("metric:revenueGrowth"), overview.growth.revenueYoy);
    assert.equal(slideMetric("companyOverview", "Revenue Growth"), overview.growth.revenueYoy);

    assert.equal(overview.growth.dilutedSharesYoy, latestMetric("shareCountChange"));
    assert.equal(latestCatalog("metric:shareCountChange"), overview.growth.dilutedSharesYoy);
    assert.equal(slideMetric("shareCount", "1Y Change"), overview.growth.dilutedSharesYoy);

    const base = overview.valuation.dcf?.scenarios.find(({ id }) => id === "base")?.impliedSharePrice ?? null;
    assert.notEqual(base, null);
    assert.equal(tearSheet.dcf?.scenarios.find(({ id }) => id === "base")?.impliedSharePrice ?? null, base);
    assert.equal(slide("valuation").dcf?.scenarios.find(({ id }) => id === "base")?.impliedSharePrice ?? null, base);
  });
});
