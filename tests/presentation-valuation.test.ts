import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import {
  buildComparableCompany,
  calculateImpliedValuation,
  computePeerStatistics,
} from "../lib/comps/analysis";
import type {
  ComparableCompany,
  ComparableCompanyInput,
} from "../lib/comps/types";
import type { HistoricalValuationViewModel } from "../lib/historical-valuation/types";
import type { CompanyOverview } from "../lib/overview";
import {
  buildPresentationCompsModel,
  buildPresentationHistoricalModel,
  buildPresentationValuationSummary,
  PRESENTATION_MAX_COMPS_METRICS,
  PRESENTATION_MAX_COMPS_PEERS,
} from "../lib/presentation-valuation";
import type { CompanyType } from "../lib/valuation/classification";

function company(
  ticker: string,
  input: {
    classification?: CompanyType;
    values?: Partial<ComparableCompanyInput["values"]>;
  } = {},
): ComparableCompany {
  const classification = input.classification ?? "operating";
  return buildComparableCompany({
    ticker,
    companyName: `${ticker} Incorporated`,
    classification,
    classificationLabel: classification,
    fiscalPeriod: "FY2025",
    fiscalPeriodEnd: "2025-12-31",
    marketPriceAsOf: "2026-01-31",
    marketPriceSource: "Test market data",
    balanceSheetAsOf: "2025-12-31",
    minorityInterest: 0,
    values: {
      price: 50,
      marketCap: 1_000,
      enterpriseValue: 900,
      revenue: 500,
      ebitda: 100,
      ebit: 80,
      netIncome: 50,
      dilutedEps: 2,
      freeCashFlow: 60,
      dilutedShares: 20,
      revenueGrowth: 0.1,
      ebitdaGrowth: 0.08,
      epsGrowth: 0.12,
      freeCashFlowGrowth: 0.07,
      grossMargin: 0.55,
      ebitdaMargin: 0.2,
      operatingMargin: 0.16,
      freeCashFlowMargin: 0.12,
      roic: 0.18,
      netDebt: -100,
      ...input.values,
    },
  });
}

function peers(count: number): ComparableCompany[] {
  return Array.from({ length: count }, (_, index) => company(`P${index + 1}`, {
    values: {
      enterpriseValue: 700 + index * 100,
      revenue: 450 + index * 10,
      ebitda: 80 + index * 5,
      dilutedEps: 1.5 + index * 0.15,
      freeCashFlow: 45 + index * 4,
    },
  }));
}

function historical(metrics: HistoricalValuationViewModel["availableMetrics"] = ["enterpriseValueToRevenue"]): HistoricalValuationViewModel {
  return {
    ticker: "TEST",
    companyName: "Test Company",
    classification: "operating",
    classificationLabel: "Operating company",
    priceSource: "Test market data",
    sampling: "monthEndPlusLatest",
    availableMetrics: metrics,
    methodology: {
      denominatorBasis: "latestCompletedFiscalYearAvailableOnMarketDate",
      shareBasis: "splitAdjustedToCurrentProviderBasis",
      balanceSheetBasis: "latestEligibleFiledSnapshotWithDebtCarryForward",
      maximumHistoryYears: 2,
    },
    series: Array.from({ length: 18 }, (_, index) => ({
      marketDate: new Date(Date.UTC(2024, index, 28)).toISOString().slice(0, 10),
      values: [
        18 + index,
        index === 5 ? "missing" as const : 2 + index * 0.1,
        9 + index * 0.2,
        12 + index * 0.2,
        15 + index * 0.25,
        0.04 + index * 0.001,
      ],
    })),
    latestObservation: null,
  };
}

function overviewForSummary(withDcf = true): CompanyOverview {
  return {
    market: { price: 50 },
    valuation: {
      dcf: withDcf ? {
        scenarios: [
          { id: "bear", label: "Bear", impliedSharePrice: 40, upside: -0.2 },
          { id: "base", label: "Base", impliedSharePrice: 60, upside: 0.2 },
          { id: "bull", label: "Bull", impliedSharePrice: 80, upside: 0.6 },
        ],
      } : null,
      dcfStatus: "DCF withheld for this issuer.",
    },
  } as CompanyOverview;
}

describe("presentation comparable companies", () => {
  it("uses all selected peers for canonical statistics while displaying at most six", () => {
    const allPeers = peers(8);
    const model = buildPresentationCompsModel(
      company("TEST"),
      allPeers,
      ["marketCap", "revenueGrowth", "enterpriseValueToRevenue"],
    );
    assert.equal(model.totalPeerCount, 8);
    assert.equal(model.peers.length, PRESENTATION_MAX_COMPS_PEERS);
    assert.equal(model.hiddenPeerCount, 2);
    const expected = computePeerStatistics(allPeers, "enterpriseValueToRevenue").median;
    const actual = model.statistics.find(({ id }) => id === "median")?.values.enterpriseValueToRevenue;
    assert.deepEqual(actual, { status: "valid", value: expected });
    assert.match(model.warnings.join(" "), /included in statistics/i);
  });

  it("caps presentation metrics without changing the underlying peer model", () => {
    const selected = [
      "marketCap", "enterpriseValue", "revenue", "revenueGrowth", "ebitda",
      "ebitdaMargin", "operatingMargin", "freeCashFlow", "roic",
    ] as const;
    const model = buildPresentationCompsModel(company("TEST"), peers(3), selected);
    assert.equal(model.metrics.length, PRESENTATION_MAX_COMPS_METRICS);
    assert.equal(model.peers[0].values.roic.status, "valid");
  });

  it("preserves missing, known zero, negative, NM, and N/A states", () => {
    const sparse = company("LOSS", { values: { revenue: 0, ebitda: -10, freeCashFlow: -5 } });
    const bank = company("BANK", { classification: "bank" });
    const missing = company("MISS", { values: { revenue: null } });
    assert.deepEqual(sparse.values.revenue, { status: "valid", value: 0 });
    assert.deepEqual(sparse.values.freeCashFlow, { status: "valid", value: -5 });
    assert.equal(sparse.values.enterpriseValueToEbitda.status, "notMeaningful");
    assert.equal(bank.values.enterpriseValueToEbitda.status, "notApplicable");
    assert.equal(missing.values.revenue.status, "missing");
  });

  it("surfaces canonical implied-valuation outputs rather than deriving a presentation multiple", () => {
    const target = company("TEST");
    const allPeers = peers(5);
    const model = buildPresentationCompsModel(target, allPeers, ["enterpriseValueToEbitda"]);
    const canonical = calculateImpliedValuation({
      target,
      peers: allPeers,
      metricId: model.impliedRange!.metricId,
      source: { type: "statistic", statistic: "median" },
    });
    assert.equal(canonical.status, "valid");
    assert.equal(model.impliedRange?.central, canonical.impliedSharePrice);
    assert.equal(model.impliedRange?.upside, canonical.upsideDownside);
  });

  it("does not invent a comparable-company module without explicit peers", () => {
    const model = buildPresentationCompsModel(company("TEST"), [], ["priceToEarnings"]);
    assert.equal(model.available, false);
    assert.equal(model.impliedRange, null);
    assert.match(model.warnings.join(" "), /explicitly selected/i);
  });
});

describe("presentation historical valuation", () => {
  it("uses canonical point-in-time series, preserves gaps, and computes existing statistics", () => {
    const model = buildPresentationHistoricalModel(historical(), "enterpriseValueToRevenue", "5Y");
    assert.equal(model.available, true);
    assert.equal(model.values[5], null);
    assert.equal(model.statistics?.observationCount, 17);
    assert.ok(model.statistics?.median);
    assert.match(model.positionLabel, /historical median/i);
  });

  it("falls back to an applicable historical metric for a reduced bank set", () => {
    const model = buildPresentationHistoricalModel(historical(["priceToEarnings"]), "enterpriseValueToRevenue", "5Y");
    assert.equal(model.metricId, "priceToEarnings");
    assert.match(model.warning ?? "", /unavailable/i);
  });

  it("returns a deliberate unavailable state for sparse history", () => {
    const model = buildPresentationHistoricalModel(null, "priceToEarnings", "5Y");
    assert.equal(model.available, false);
    assert.equal(model.values.length, 0);
  });
});

describe("consolidated valuation presentation", () => {
  it("keeps share-price ranges separate from historical multiple context", () => {
    const comps = buildPresentationCompsModel(company("TEST"), peers(5), ["enterpriseValueToEbitda"]);
    const history = buildPresentationHistoricalModel(historical(), "enterpriseValueToRevenue", "5Y");
    const summary = buildPresentationValuationSummary({
      overview: overviewForSummary(),
      methods: ["dcf", "comps", "historical"],
      comps,
      historical: history,
    });
    assert.deepEqual(summary.ranges.map(({ id }) => id), ["dcf", "comps"]);
    assert.equal(summary.historical?.metricId, "enterpriseValueToRevenue");
    const dcf = summary.ranges.find(({ id }) => id === "dcf");
    assert.deepEqual(dcf && { low: dcf.low, central: dcf.central, high: dcf.high }, {
      low: 40,
      central: 60,
      high: 80,
    });
  });

  it("suppresses unsupported DCF instead of fabricating a valuation range", () => {
    const summary = buildPresentationValuationSummary({
      overview: overviewForSummary(false),
      methods: ["dcf", "historical"],
      comps: null,
      historical: buildPresentationHistoricalModel(historical(["priceToEarnings"]), "priceToEarnings", "5Y"),
    });
    assert.equal(summary.ranges.some(({ id }) => id === "dcf"), false);
    assert.match(summary.warnings.join(" "), /withheld/i);
  });

  it("never emits non-finite presentation positions", () => {
    const summary = buildPresentationValuationSummary({
      overview: overviewForSummary(),
      methods: ["dcf"],
      comps: null,
      historical: buildPresentationHistoricalModel(null, "priceToEarnings", "5Y"),
    });
    const values = summary.ranges.flatMap((range) => [range.lowPosition, range.centralPosition, range.highPosition]);
    assert.equal(values.every(Number.isFinite), true);
  });
});

describe("presentation valuation layout contracts", () => {
  it("uses semantic tables, a fixed five-by-five sensitivity rule, and overflow measurement", () => {
    const root = process.cwd();
    const document = fs.readFileSync(path.join(root, "components", "presentation", "PresentationDocument.tsx"), "utf8");
    const builder = fs.readFileSync(path.join(root, "components", "presentation", "PresentationBuilder.tsx"), "utf8");
    const css = fs.readFileSync(path.join(root, "app", "globals.css"), "utf8");
    assert.match(document, /aria-label=.*comparable companies/);
    assert.match(document, /scope="row"/);
    assert.match(builder, /fixed 5×5 grid/);
    assert.match(css, /presentation-comps-table-wrap/);
    assert.match(css, /presentation-sensitivity-table-wrap/);
    assert.match(builder, /evaluateSlideFit/);
  });
});
