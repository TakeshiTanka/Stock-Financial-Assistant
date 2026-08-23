import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  buildHistoricalObservations,
  computeHistoricalSeriesStatistics,
  computeHistoricalStatistics,
  observationsForPeriod,
  sampleMonthEndPrices,
} from "../lib/historical-valuation/engine";
import {
  buildHistoricalValuationFromData,
  buildHistoricalFinancialStates,
  buildHistoricalValuationViewModel,
  primaryAnnualFilingDate,
} from "../lib/historical-valuation/company";
import { buildHistoricalValuationLineage } from "../lib/historical-valuation/provenance";
import { latestBalanceSheet } from "../lib/balance-sheet";
import type { CompanyData } from "../lib/company-data";
import type {
  HistoricalBalanceState,
  HistoricalFinancialState,
  HistoricalValuationMetricId,
  HistoricalValuationObservation,
} from "../lib/historical-valuation/types";
import { normalizeCompanyFacts, type CompanyFacts } from "../lib/sec/normalize";
import type { Financials } from "../lib/types";

function financialState(overrides: Partial<HistoricalFinancialState> = {}): HistoricalFinancialState {
  return {
    periodKey: "2023",
    periodLabel: "FY2023",
    periodEnd: "2023-12-31",
    filingDate: "2024-02-20",
    values: {
      revenue: 100,
      ebitda: 25,
      ebit: 20,
      dilutedEps: 5,
      freeCashFlow: 10,
      dilutedShares: 10,
    },
    availableOn: {
      revenue: "2024-02-20",
      ebitda: "2024-02-20",
      ebit: "2024-02-20",
      dilutedEps: "2024-02-20",
      freeCashFlow: "2024-02-20",
      dilutedShares: "2024-02-20",
    },
    dilutedSharesReported: 10,
    dilutedShareAdjustmentFactor: 1,
    dilutedShareAdjustmentStatus: "noAdjustment",
    ...overrides,
  };
}

function balanceState(overrides: Partial<HistoricalBalanceState> = {}): HistoricalBalanceState {
  return {
    availableOn: "2024-02-20",
    periodKey: "2023",
    periodEnd: "2023-12-31",
    filingDate: "2024-02-20",
    debtPeriodKey: "2023",
    debtPeriodEnd: "2023-12-31",
    debtFilingDate: "2024-02-20",
    cash: 20,
    totalDebt: 40,
    netDebt: 20,
    minorityInterest: 0,
    sharesOutstanding: 10,
    sharesReported: 10,
    sharesFilingDate: "2024-02-20",
    shareAdjustmentFactor: 1,
    shareAdjustmentStatus: "noAdjustment",
    debtStatus: "reported",
    ...overrides,
  };
}

function observations(options: {
  prices?: Array<{ date: string; close: number }>;
  financialStates?: HistoricalFinancialState[];
  balanceStates?: HistoricalBalanceState[];
  classification?: "operating" | "bank" | "reit";
} = {}): HistoricalValuationObservation[] {
  return buildHistoricalObservations({
    ticker: "TEST",
    companyName: "Test Company",
    classification: options.classification ?? "operating",
    classificationLabel: options.classification ?? "Operating company",
    marketPriceSource: "Test prices",
    prices: options.prices ?? [{ date: "2024-03-29", close: 100 }],
    financialStates: options.financialStates ?? [financialState()],
    balanceStates: options.balanceStates ?? [balanceState()],
  });
}

function validValue(
  observation: HistoricalValuationObservation,
  metricId: HistoricalValuationMetricId,
): number {
  const state = observation.multiples[metricId];
  assert.equal(state.status, "valid");
  return state.status === "valid" ? state.value : Number.NaN;
}

describe("historical valuation point-in-time selection", () => {
  it("cannot use an annual filing submitted after the market date", () => {
    const prior = financialState();
    const future = financialState({
      periodKey: "2024",
      periodLabel: "FY2024",
      periodEnd: "2024-12-31",
      filingDate: "2025-02-20",
      values: { ...financialState().values, revenue: 200, dilutedEps: 10 },
      availableOn: Object.fromEntries(
        Object.keys(financialState().availableOn).map((key) => [key, "2025-02-20"]),
      ) as HistoricalFinancialState["availableOn"],
    });
    const result = observations({
      prices: [
        { date: "2025-01-15", close: 100 },
        { date: "2025-02-21", close: 100 },
      ],
      financialStates: [prior, future],
    });

    assert.equal(result[0].financialPeriod?.key, "2023");
    assert.equal(result[0].components.denominators.revenue, 100);
    assert.equal(result[1].financialPeriod?.key, "2024");
    assert.equal(result[1].components.denominators.revenue, 200);
  });

  it("withholds a later first-reported metric until that fact is public", () => {
    const state = financialState({
      availableOn: { ...financialState().availableOn, ebitda: "2024-03-15" },
    });
    const result = observations({
      prices: [
        { date: "2024-02-29", close: 100 },
        { date: "2024-03-29", close: 100 },
      ],
      financialStates: [state],
    });
    assert.equal(result[0].multiples.enterpriseValueToEbitda.status, "missing");
    assert.equal(result[1].multiples.enterpriseValueToEbitda.status, "valid");
  });

  it("uses the latest eligible balance sheet and never a future debt snapshot", () => {
    const future = balanceState({
      availableOn: "2024-05-01",
      periodKey: "Q:2024-Q1",
      periodEnd: "2024-03-31",
      filingDate: "2024-05-01",
      debtPeriodKey: "Q:2024-Q1",
      debtPeriodEnd: "2024-03-31",
      debtFilingDate: "2024-05-01",
      totalDebt: 200,
      netDebt: 180,
    });
    const result = observations({
      prices: [
        { date: "2024-04-30", close: 100 },
        { date: "2024-05-31", close: 100 },
      ],
      balanceStates: [balanceState(), future],
    });
    assert.equal(result[0].components.totalDebt, 40);
    assert.equal(result[1].components.totalDebt, 200);
  });

  it("carries an eligible balance sheet forward between filings", () => {
    const result = observations({
      prices: [
        { date: "2024-03-29", close: 100 },
        { date: "2024-04-30", close: 110 },
      ],
    });
    assert.equal(result[0].balanceSheet?.end, "2023-12-31");
    assert.equal(result[1].balanceSheet?.end, "2023-12-31");
    assert.equal(result[1].components.netDebt, 20);
  });

  it("never carries a debt reporting period backward into an older cash snapshot", async () => {
    const { latestBalanceSheet } = await import("../lib/balance-sheet");
    const financials: Financials = {
      profile: { cik: "1", ticker: "TEST", name: "Test" },
      annual: [
        { key: "2023", fiscalYear: 2023, fiscalPeriod: "FY", end: "2023-12-31" },
        { key: "2024", fiscalYear: 2024, fiscalPeriod: "FY", end: "2024-12-31" },
      ],
      quarterly: [],
      facts: {
        totalEquity: {
          "2023": { value: 100, tag: "Equity", filed: "2024-02-20" },
        },
        cashAndEquivalents: {
          "2023": { value: 20, tag: "Cash", filed: "2024-02-20" },
        },
        totalDebt: {
          "2024": { value: 80, tag: "Debt", filed: "2025-02-20" },
        },
      },
      fetchedAt: "2025-02-20T00:00:00Z",
    };
    const snapshot = latestBalanceSheet(financials);
    assert.equal(snapshot?.asOf, "2023-12-31");
    assert.equal(snapshot?.totalDebt, null);
    assert.equal(snapshot?.debtAsOf, "2023-12-31");
  });
});

describe("historical market capitalization and enterprise value", () => {
  it("uses period-end shares and the canonical EV bridge", () => {
    const point = observations()[0];
    assert.equal(point.shareBasis.kind, "splitAdjustedPeriodEnd");
    assert.equal(point.components.marketCap, 1_000);
    assert.equal(point.components.enterpriseValue, 1_020);
    assert.equal(validValue(point, "enterpriseValueToRevenue"), 10.2);
  });

  it("preserves reported zero debt and net cash", () => {
    const point = observations({
      balanceStates: [balanceState({ totalDebt: 0, cash: 100, netDebt: -100, debtStatus: "knownZero" })],
    })[0];
    assert.equal(point.components.totalDebt, 0);
    assert.equal(point.components.enterpriseValue, 900);
  });

  it("keeps EV missing when debt or cash cannot be resolved", () => {
    const point = observations({
      balanceStates: [balanceState({ totalDebt: null, cash: null, netDebt: null, debtStatus: "missing" })],
    })[0];
    assert.equal(point.components.enterpriseValue, null);
    assert.equal(point.multiples.enterpriseValueToRevenue.status, "missing");
  });

  it("falls back explicitly to split-adjusted diluted weighted-average shares", () => {
    const point = observations({ balanceStates: [balanceState({ sharesOutstanding: null })] })[0];
    assert.equal(point.shareBasis.kind, "splitAdjustedDilutedWeightedAverage");
    assert.equal(point.components.marketCap, 1_000);
  });

  it("withholds market cap and equity multiples when both share bases are missing", () => {
    const state = financialState({
      values: { ...financialState().values, dilutedShares: null },
      availableOn: { ...financialState().availableOn, dilutedShares: null },
    });
    const point = observations({
      financialStates: [state],
      balanceStates: [balanceState({ sharesOutstanding: null })],
    })[0];
    assert.equal(point.components.marketCap, null);
    assert.equal(point.multiples.priceToFreeCashFlow.status, "missing");
  });
});

describe("historical multiple semantics and applicability", () => {
  it("uses the complete shared Phase 6A multiple set", () => {
    const point = observations()[0];
    assert.equal(validValue(point, "priceToEarnings"), 20);
    assert.equal(validValue(point, "enterpriseValueToRevenue"), 10.2);
    assert.equal(validValue(point, "enterpriseValueToEbitda"), 40.8);
    assert.equal(validValue(point, "enterpriseValueToEbit"), 51);
    assert.equal(validValue(point, "priceToFreeCashFlow"), 100);
    assert.equal(validValue(point, "freeCashFlowYield"), 0.01);
  });

  it("marks zero and negative earnings denominators NM without non-finite output", () => {
    for (const dilutedEps of [0, -1]) {
      const state = financialState({ values: { ...financialState().values, dilutedEps } });
      const point = observations({ financialStates: [state] })[0];
      assert.equal(point.multiples.priceToEarnings.status, "notMeaningful");
      assert.doesNotMatch(JSON.stringify(point), /Infinity|NaN/);
    }
  });

  it("marks P/FCF NM while preserving a signed negative FCF yield", () => {
    const state = financialState({ values: { ...financialState().values, freeCashFlow: -10 } });
    const point = observations({ financialStates: [state] })[0];
    assert.equal(point.multiples.priceToFreeCashFlow.status, "notMeaningful");
    assert.equal(validValue(point, "freeCashFlowYield"), -0.01);
  });

  it("withholds industrial EV construction and multiples for a bank", () => {
    const point = observations({ classification: "bank" })[0];
    assert.equal(point.components.enterpriseValue, null);
    assert.equal(point.multiples.enterpriseValueToRevenue.status, "notApplicable");
    assert.equal(point.multiples.enterpriseValueToEbitda.status, "notApplicable");
    assert.equal(point.multiples.priceToEarnings.status, "valid");
  });

  it("retains only the reduced canonical REIT set", () => {
    const point = observations({ classification: "reit" })[0];
    assert.equal(point.multiples.enterpriseValueToRevenue.status, "valid");
    assert.equal(point.multiples.priceToEarnings.status, "valid");
    assert.equal(point.multiples.enterpriseValueToEbitda.status, "notApplicable");
    assert.equal(point.multiples.priceToFreeCashFlow.status, "notApplicable");
  });
});

describe("historical sampling and statistics", () => {
  it("takes the last actual trading close in each month and never a future price", () => {
    const sampled = sampleMonthEndPrices([
      { date: "2025-01-30", close: 10 },
      { date: "2025-01-31", close: 11 },
      { date: "2025-02-27", close: 12 },
    ]);
    assert.deepEqual(sampled, [
      { date: "2025-01-31", close: 11 },
      { date: "2025-02-27", close: 12 },
    ]);
  });

  it("uses the latest observed close for the incomplete current month", () => {
    const sampled = sampleMonthEndPrices(
      [{ date: "2025-02-27", close: 12 }, { date: "2025-03-10", close: 13 }],
      { price: 14, asOf: "2025-03-11" },
    );
    assert.equal(sampled.at(-1)?.date, "2025-03-11");
    assert.equal(sampled.at(-1)?.close, 14);
  });

  it("computes the full statistic set and current percentile from valid points", () => {
    const points = Array.from({ length: 12 }, (_, index) => ({
      date: `2024-${String(index + 1).padStart(2, "0")}-28`,
      close: (index + 1) * 5,
    }));
    const result = observations({ prices: points });
    const stats = computeHistoricalStatistics(result, "priceToEarnings", "1Y");
    assert.equal(stats.observationCount, 11);
    assert.equal(stats.sufficient, true);
    assert.equal(stats.low, 2);
    assert.equal(stats.median, 7);
    assert.equal(stats.mean, 7);
    assert.equal(stats.high, 12);
    assert.ok(Math.abs(stats.currentPercentile! - (10.5 / 11) * 100) < 1e-10);
    assert.ok(Math.abs(stats.premiumDiscount! - (12 / 7 - 1)) < 1e-10);
  });

  it("excludes missing and NM observations and rejects sparse evidence", () => {
    const base = observations({
      prices: Array.from({ length: 5 }, (_, index) => ({
        date: `2024-0${index + 3}-28`,
        close: 100 + index,
      })),
    });
    base[0].multiples.priceToEarnings = { status: "missing", reason: "test" };
    base[1].multiples.priceToEarnings = { status: "notMeaningful", reason: "test" };
    const stats = computeHistoricalStatistics(base, "priceToEarnings", "1Y");
    assert.equal(stats.observationCount, 3);
    assert.equal(stats.sufficient, false);
    assert.equal(stats.median, null);
    assert.equal(stats.currentPercentile, null);
  });

  it("filters 1Y, 3Y, 5Y, and Max windows against the latest market date", () => {
    const result = observations({
      prices: [
        { date: "2019-12-31", close: 100 },
        { date: "2021-12-31", close: 100 },
        { date: "2024-01-02", close: 100 },
        { date: "2024-12-31", close: 100 },
      ],
    });
    assert.equal(observationsForPeriod(result, "1Y").length, 2);
    assert.equal(observationsForPeriod(result, "3Y").length, 3);
    assert.equal(observationsForPeriod(result, "5Y").length, 4);
    assert.equal(observationsForPeriod(result, "max").length, 4);
  });
});

describe("historical split basis", () => {
  function fixtureFinancials(ticker: "AAPL" | "NVDA"): Financials {
    const raw = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "tests", "fixtures", `${ticker}.json`), "utf8"),
    ) as CompanyFacts;
    return {
      profile: { cik: ticker === "AAPL" ? "0000320193" : "0001045810", ticker, name: ticker },
      ...normalizeCompanyFacts(raw),
      fetchedAt: "2026-01-01T00:00:00Z",
    };
  }

  it("restates pre-split Apple EPS and shares exactly once", () => {
    const states = buildHistoricalFinancialStates(fixtureFinancials("AAPL"), [{
      date: "2020-08-31", numerator: 4, denominator: 1, factor: 4, source: "test",
    }]);
    const before = states.find((state) => state.periodEnd < "2020-08-31" && state.values.dilutedEps !== null)!;
    assert.ok(before);
    assert.equal(before.dilutedShareAdjustmentFactor, 4);
    assert.equal(before.values.dilutedShares, before.dilutedSharesReported! * 4);
  });

  it("compounds NVIDIA's major split factors without touching dollar denominators", () => {
    const states = buildHistoricalFinancialStates(fixtureFinancials("NVDA"), [
      { date: "2021-07-20", numerator: 4, denominator: 1, factor: 4, source: "test" },
      { date: "2024-06-10", numerator: 10, denominator: 1, factor: 10, source: "test" },
    ]);
    const before = states.find((state) => state.periodEnd < "2021-07-20" && state.values.dilutedEps !== null)!;
    assert.ok(before);
    assert.equal(before.dilutedShareAdjustmentFactor, 40);
    assert.equal(before.values.dilutedShares, before.dilutedSharesReported! * 40);
  });

  it("does not create a mechanical valuation jump across an adjusted split basis", () => {
    const result = observations({
      prices: [
        { date: "2024-05-31", close: 25 },
        { date: "2024-06-28", close: 25 },
      ],
      financialStates: [financialState({
        values: { ...financialState().values, dilutedEps: 1, dilutedShares: 400 },
        dilutedSharesReported: 100,
        dilutedShareAdjustmentFactor: 4,
        dilutedShareAdjustmentStatus: "adjusted",
      })],
      balanceStates: [balanceState({
        sharesOutstanding: 400,
        sharesReported: 100,
        shareAdjustmentFactor: 4,
        shareAdjustmentStatus: "adjusted",
      })],
    });
    assert.equal(validValue(result[0], "priceToEarnings"), 25);
    assert.equal(validValue(result[1], "priceToEarnings"), 25);
  });
});

describe("annual filing metadata", () => {
  it("uses the primary annual filing date rather than the fiscal period end", () => {
    const period = { key: "2024", fiscalYear: 2024, fiscalPeriod: "FY", end: "2024-12-31" };
    const financials = {
      facts: {
        revenue: { "2024": { value: 1, tag: "Revenue", end: "2024-12-31", form: "10-K", filed: "2025-02-20" } },
        netIncome: { "2024": { value: 1, tag: "NetIncome", end: "2024-12-31", form: "10-K", filed: "2025-02-20" } },
        totalAssets: { "2024": { value: 1, tag: "Assets", end: "2024-12-31", form: "10-K", filed: "2026-02-20" } },
      },
    };
    assert.equal(primaryAnnualFilingDate(financials, period), "2025-02-20");
  });

  it("builds calculated historical provenance lazily from market and SEC inputs", () => {
    const financials = fixtureCompanyFinancials("AAPL");
    const data: CompanyData = {
      financials,
      prices: {
        ticker: "AAPL",
        points: [{ date: "2026-08-14", close: 200 }],
        latest: 200,
        asOf: "2026-08-14",
        change1y: null,
        splits: [],
        source: "Test prices",
        fetchedAt: "2026-08-14T00:00:00Z",
      },
      marketCap: null,
      enterpriseValue: null,
      latestAnnual: financials.annual.at(-1)?.key ?? null,
      balanceSheet: latestBalanceSheet(financials),
    };
    const historical = buildHistoricalValuationFromData(data);
    const point = historical.observations.at(-1)!;
    const lineage = buildHistoricalValuationLineage(data, point, "priceToEarnings");
    assert.match(lineage.formula, /market price/i);
    assert.ok(lineage.inputs.some((input) => input.source === "marketData"));
    assert.ok(lineage.inputs.some((input) => input.accession));
  });

  it("compacts transport without changing historical statistics", () => {
    const source = observations({
      prices: Array.from({ length: 12 }, (_, index) => ({
        date: `2024-${String(index + 1).padStart(2, "0")}-28`,
        close: (index + 1) * 5,
      })),
    });
    const data = {
      ticker: "TEST",
      companyName: "Test Company",
      classification: "operating" as const,
      classificationLabel: "Operating company",
      priceSource: "Test prices",
      sampling: "monthEndPlusLatest" as const,
      availableMetrics: ["priceToEarnings" as const],
      observations: source,
      methodology: {
        denominatorBasis: "latestCompletedFiscalYearAvailableOnMarketDate" as const,
        shareBasis: "splitAdjustedToCurrentProviderBasis" as const,
        balanceSheetBasis: "latestEligibleFiledSnapshotWithDebtCarryForward" as const,
        maximumHistoryYears: 1,
      },
    };
    const view = buildHistoricalValuationViewModel(data);
    assert.equal(view.series.length, source.length);
    assert.doesNotMatch(JSON.stringify(view.series), /components|balanceSheet|financialPeriod/);
    assert.deepEqual(
      computeHistoricalSeriesStatistics(view.series, "priceToEarnings", "1Y"),
      computeHistoricalStatistics(source, "priceToEarnings", "1Y"),
    );
  });
});

function fixtureCompanyFinancials(ticker: "AAPL" | "NVDA"): Financials {
  const raw = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "tests", "fixtures", `${ticker}.json`), "utf8"),
  ) as CompanyFacts;
  return {
    profile: { cik: ticker === "AAPL" ? "0000320193" : "0001045810", ticker, name: ticker },
    ...normalizeCompanyFacts(raw),
    fetchedAt: "2026-01-01T00:00:00Z",
  };
}
