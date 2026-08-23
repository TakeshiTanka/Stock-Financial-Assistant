import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { latestBalanceSheet } from "../lib/balance-sheet";
import type { CompanyData } from "../lib/company-data";
import {
  buildComparableCompany,
  calculateImpliedValuation,
  computePeerStatistics,
  mixedPeerGroupWarning,
  resolveComparableMultiple,
  targetPremiumDiscount,
} from "../lib/comps/analysis";
import {
  addCompsPeer,
  defaultCompsConfig,
  migrateCompsConfig,
  moveCompsPeer,
  removeCompsPeer,
} from "../lib/comps/config";
import { mapWithConcurrency } from "../lib/comps/load";
import { buildComparableCompanyFromData } from "../lib/comps/company";
import {
  readCompsPreference,
  resetCompsPreference,
  writeCompsPreference,
  type CompsStorageLike,
} from "../lib/comps/preferences";
import type {
  ComparableCompany,
  ComparableCompanyInput,
  CompsMetricId,
  CompsValueState,
  ImpliedValuationMetric,
} from "../lib/comps/types";
import { MAX_COMPS_PEERS } from "../lib/comps/types";
import { buildCompanyOverview } from "../lib/overview";
import { normalizeCompanyFacts, type CompanyFacts } from "../lib/sec/normalize";

function company(
  ticker: string,
  overrides: Partial<ComparableCompanyInput["values"]> = {},
  classification: ComparableCompanyInput["classification"] = "operating",
): ComparableCompany {
  return buildComparableCompany({
    ticker,
    companyName: `${ticker} Incorporated`,
    classification,
    classificationLabel: classification,
    fiscalPeriod: "2025",
    fiscalPeriodEnd: "2025-12-31",
    marketPriceAsOf: "2026-01-30",
    marketPriceSource: "Test market data",
    balanceSheetAsOf: "2025-12-31",
    minorityInterest: 20,
    values: {
      price: 100,
      marketCap: 1_000,
      enterpriseValue: 1_100,
      revenue: 100,
      ebitda: 25,
      ebit: 20,
      netIncome: 10,
      dilutedEps: 5,
      freeCashFlow: 10,
      dilutedShares: 10,
      revenueGrowth: 0.1,
      ebitdaGrowth: 0.12,
      epsGrowth: 0.15,
      freeCashFlowGrowth: 0.08,
      grossMargin: 0.6,
      ebitdaMargin: 0.25,
      operatingMargin: 0.2,
      freeCashFlowMargin: 0.1,
      roic: 0.18,
      netDebt: 100,
      ...overrides,
    },
  });
}

const value = (row: ComparableCompany, metric: CompsMetricId): number => {
  const state = row.values[metric];
  assert.equal(state.status, "valid");
  return (state as Extract<CompsValueState, { status: "valid" }>).value;
};

describe("comparable-company financial states", () => {
  it("selects financial values from CompanyOverview and the canonical metric engine", () => {
    const raw = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "tests", "fixtures", "AAPL.json"), "utf8"),
    ) as CompanyFacts;
    const normalized = normalizeCompanyFacts(raw);
    const financials: CompanyData["financials"] = {
      profile: { cik: "0000320193", ticker: "AAPL", name: "Apple Inc.", sic: "3571" },
      ...normalized,
      fetchedAt: "2026-01-01T00:00:00Z",
    };
    const data: CompanyData = {
      financials,
      prices: {
        ticker: "AAPL",
        points: [{ date: "2026-01-02", close: 200 }],
        latest: 200,
        asOf: "2026-01-02",
        change1y: null,
        splits: [],
        source: "Test market data",
        fetchedAt: "2026-01-02T00:00:00Z",
      },
      marketCap: 3_000_000_000_000,
      enterpriseValue: 3_020_000_000_000,
      latestAnnual: financials.annual.at(-1)?.key ?? null,
      balanceSheet: latestBalanceSheet(financials),
    };
    const overview = buildCompanyOverview(data);
    const comparable = buildComparableCompanyFromData(data);

    assert.equal(value(comparable, "revenue"), overview.financial.revenue);
    assert.equal(value(comparable, "freeCashFlow"), overview.financial.freeCashFlow);
    assert.equal(value(comparable, "dilutedEps"), overview.history.dilutedEps.at(-1));
    assert.equal(value(comparable, "netDebt"), overview.financial.netDebt);
    assert.equal(comparable.fiscalPeriod, overview.latestPeriod?.key);
  });

  it("calculates the focused multiple set centrally", () => {
    const row = company("TEST");
    assert.equal(value(row, "enterpriseValueToRevenue"), 11);
    assert.equal(value(row, "enterpriseValueToEbitda"), 44);
    assert.equal(value(row, "enterpriseValueToEbit"), 55);
    assert.equal(value(row, "priceToEarnings"), 20);
    assert.equal(value(row, "priceToFreeCashFlow"), 100);
    assert.equal(value(row, "freeCashFlowYield"), 0.01);
  });

  it("preserves missing enterprise value when debt or cash prevents canonical construction", () => {
    const row = company("MISS", { enterpriseValue: null, netDebt: null });
    assert.equal(row.values.enterpriseValue.status, "missing");
    assert.equal(row.values.enterpriseValueToRevenue.status, "missing");
    assert.equal(row.values.netDebt.status, "missing");
  });

  it("distinguishes reported zero debt and a net-cash bridge from missing", () => {
    const row = company("CASH", { netDebt: -100, enterpriseValue: 880 });
    assert.equal(value(row, "netDebt"), -100);
    assert.equal(value(row, "netDebtToEbitda"), -4);
  });

  for (const ebitda of [-1, 0]) {
    it(`marks EV/EBITDA and leverage NM when EBITDA is ${ebitda}`, () => {
      const row = company("LOSS", { ebitda });
      assert.equal(row.values.ebitda.status, "valid");
      assert.equal(row.values.enterpriseValueToEbitda.status, "notMeaningful");
      assert.equal(row.values.netDebtToEbitda.status, "notMeaningful");
    });
  }

  for (const dilutedEps of [-1, 0]) {
    it(`marks P/E NM when diluted EPS is ${dilutedEps}`, () => {
      assert.equal(company("LOSS", { dilutedEps }).values.priceToEarnings.status, "notMeaningful");
    });
  }

  it("marks P/FCF NM but preserves a negative FCF yield", () => {
    const row = company("BURN", { freeCashFlow: -10 });
    assert.equal(row.values.priceToFreeCashFlow.status, "notMeaningful");
    assert.equal(value(row, "freeCashFlowYield"), -0.01);
  });

  it("preserves missing FCF across the multiple and yield", () => {
    const row = company("MISS", { freeCashFlow: null });
    assert.equal(row.values.freeCashFlow.status, "missing");
    assert.equal(row.values.priceToFreeCashFlow.status, "missing");
    assert.equal(row.values.freeCashFlowYield.status, "missing");
  });

  it("never returns Infinity or NaN from zero denominators", () => {
    const state = resolveComparableMultiple(
      { status: "valid", value: 100 },
      { status: "valid", value: 0 },
    );
    assert.equal(state.status, "notMeaningful");
    assert.doesNotMatch(JSON.stringify(state), /Infinity|NaN/);
  });

  it("withholds enterprise and industrial metrics for a bank", () => {
    const row = company("BANK", {}, "bank");
    assert.equal(row.values.enterpriseValue.status, "notApplicable");
    assert.equal(row.values.enterpriseValueToEbitda.status, "notApplicable");
    assert.equal(row.values.netDebt.status, "notApplicable");
    assert.equal(row.values.priceToEarnings.status, "valid");
  });

  it("uses a reduced REIT set without fabricating FFO or AFFO", () => {
    const row = company("REIT", {}, "reit");
    assert.equal(row.values.enterpriseValueToRevenue.status, "valid");
    assert.equal(row.values.enterpriseValueToEbitda.status, "notApplicable");
    assert.equal(row.values.priceToFreeCashFlow.status, "notApplicable");
    assert.match(row.warnings.join(" "), /FFO\/AFFO/);
  });
});

describe("peer statistics", () => {
  it("calculates low, quartiles, median, mean, and high from valid peers", () => {
    const peers = [5, 10, 20, 25].map((multiple, index) =>
      company(`P${index}`, { enterpriseValue: multiple * 100 }),
    );
    const stats = computePeerStatistics(peers, "enterpriseValueToRevenue");
    assert.deepEqual(
      [stats.low, stats.percentile25, stats.median, stats.mean, stats.percentile75, stats.high],
      [5, 8.75, 15, 15, 21.25, 25],
    );
    assert.equal(stats.quality, "adequate");
  });

  it("excludes missing, NM, not-applicable, and non-finite observations", () => {
    const validPeer = company("GOOD", { enterpriseValue: 1_000 });
    const missing = company("MISS", { enterpriseValue: null });
    const nm = company("NM", { revenue: -1 });
    const notApplicable = company("BANK", {}, "bank");
    const manualNonFinite = company("INF");
    manualNonFinite.values.enterpriseValueToRevenue = { status: "valid", value: Number.POSITIVE_INFINITY };
    const stats = computePeerStatistics(
      [validPeer, missing, nm, notApplicable, manualNonFinite],
      "enterpriseValueToRevenue",
    );
    assert.equal(stats.observationCount, 1);
    assert.equal(stats.quality, "unavailable");
    assert.equal(stats.median, null);
  });

  it("refuses a one-company median and labels two observations weak", () => {
    assert.equal(computePeerStatistics([company("ONE")], "priceToEarnings").median, null);
    const two = computePeerStatistics([company("ONE"), company("TWO")], "priceToEarnings");
    assert.equal(two.median, 20);
    assert.equal(two.quality, "weak");
  });

  it("retains duplicate valid observations and extreme values without silently trimming", () => {
    const peers = [10, 10, 1_000].map((multiple, index) =>
      company(`X${index}`, { enterpriseValue: multiple * 100 }),
    );
    const stats = computePeerStatistics(peers, "enterpriseValueToRevenue");
    assert.equal(stats.observationCount, 3);
    assert.equal(stats.median, 10);
    assert.equal(stats.high, 1_000);
    assert.equal(stats.mean, 340);
  });
});

describe("implied valuation", () => {
  const peers = [company("P1"), company("P2")];
  const source = { type: "statistic", statistic: "median" } as const;

  function implied(metricId: ImpliedValuationMetric, target = company("TARGET")) {
    return calculateImpliedValuation({ target, peers, metricId, source });
  }

  it("bridges EV/Revenue through net cash and minority interest", () => {
    const target = company("TARGET", { revenue: 200, netDebt: -100, dilutedShares: 10 });
    const result = implied("enterpriseValueToRevenue", target);
    assert.equal(result.status, "valid");
    assert.equal(result.selectedMultiple, 11);
    assert.equal(result.impliedEnterpriseValue, 2_200);
    assert.equal(result.impliedEquityValue, 2_280);
    assert.equal(result.impliedSharePrice, 228);
    assert.ok(Math.abs(result.upsideDownside! - 1.28) < 1e-12);
  });

  it("supports EV/EBITDA and EV/EBIT with the same canonical bridge", () => {
    assert.equal(implied("enterpriseValueToEbitda").status, "valid");
    assert.equal(implied("enterpriseValueToEbit").status, "valid");
  });

  it("derives P/E share price on the same split-adjusted EPS basis", () => {
    const result = implied("priceToEarnings");
    assert.equal(result.selectedMultiple, 20);
    assert.equal(result.impliedSharePrice, 100);
    assert.equal(result.impliedEquityValue, 1_000);
    assert.equal(result.impliedEnterpriseValue, null);
  });

  it("derives P/FCF equity value before dividing by diluted shares", () => {
    const result = implied("priceToFreeCashFlow");
    assert.equal(result.selectedMultiple, 100);
    assert.equal(result.impliedEquityValue, 1_000);
    assert.equal(result.impliedSharePrice, 100);
  });

  it("withholds implied value when the EV bridge, shares, price, or denominator is missing", () => {
    assert.equal(implied("enterpriseValueToRevenue", company("T", { netDebt: null })).status, "missing");
    assert.equal(implied("enterpriseValueToRevenue", company("T", { dilutedShares: null })).status, "missing");
    assert.equal(implied("enterpriseValueToRevenue", company("T", { dilutedShares: 0 })).status, "notMeaningful");
    assert.equal(implied("enterpriseValueToRevenue", company("T", { revenue: null })).status, "missing");
    const withoutPrice = implied("enterpriseValueToRevenue", company("T", { price: null }));
    assert.equal(withoutPrice.status, "valid");
    assert.equal(withoutPrice.upsideDownside, null);
  });

  it("supports an individual valid peer as the selected source", () => {
    const result = calculateImpliedValuation({
      target: company("TARGET"),
      peers,
      metricId: "priceToEarnings",
      source: { type: "peer", ticker: "P1" },
    });
    assert.equal(result.status, "valid");
    assert.equal(result.sourceLabel, "P1");
  });

  it("calculates a target premium only from positive valid evidence", () => {
    const target = company("TARGET", { enterpriseValue: 1_500 });
    const stats = computePeerStatistics(peers, "enterpriseValueToRevenue");
    assert.ok(Math.abs(targetPremiumDiscount(target, stats)! - (15 / 11 - 1)) < 1e-12);
    assert.equal(targetPremiumDiscount(company("LOSS", { revenue: -1 }), stats), null);
  });
});

describe("peer configuration and loading", () => {
  it("sanitizes stale configuration, target duplicates, invalid metrics, and future versions", () => {
    const config = migrateCompsConfig({
      version: 0,
      peers: [" msft ", "AAPL", "bad ticker", "MSFT"],
      selectedMetrics: ["price", "not-real"],
      impliedMetric: "priceToEarnings",
      impliedSource: { type: "peer", ticker: "MSFT" },
    }, "AAPL");
    assert.deepEqual(config.peers, ["MSFT"]);
    assert.deepEqual(config.selectedMetrics, ["price"]);
    assert.deepEqual(config.impliedSource, { type: "peer", ticker: "MSFT" });
    assert.deepEqual(migrateCompsConfig({ version: 99, peers: ["MSFT"] }, "AAPL"), defaultCompsConfig());
  });

  it("adds, removes, reorders, limits, and resets manual peers deterministically", () => {
    let config = defaultCompsConfig();
    config = addCompsPeer(config, "msft", "AAPL");
    config = addCompsPeer(config, "AMZN", "AAPL");
    config = addCompsPeer(config, "AAPL", "AAPL");
    assert.deepEqual(config.peers, ["MSFT", "AMZN"]);
    config = moveCompsPeer(config, "AMZN", -1);
    assert.deepEqual(config.peers, ["AMZN", "MSFT"]);
    config = { ...config, impliedSource: { type: "peer", ticker: "MSFT" } };
    config = removeCompsPeer(config, "MSFT");
    assert.deepEqual(config.peers, ["AMZN"]);
    assert.deepEqual(config.impliedSource, { type: "statistic", statistic: "median" });
    assert.deepEqual(defaultCompsConfig().peers, []);
  });

  it("enforces the peer limit without discarding existing selection", () => {
    let config = defaultCompsConfig();
    for (let index = 0; index < MAX_COMPS_PEERS + 2; index += 1) {
      config = addCompsPeer(config, `P${index}`, "TARGET");
    }
    assert.equal(config.peers.length, MAX_COMPS_PEERS);
    assert.deepEqual(config.peers, Array.from({ length: MAX_COMPS_PEERS }, (_, index) => `P${index}`));
  });

  it("persists a target-specific peer set and resets it safely", () => {
    const values = new Map<string, string>();
    const storage: CompsStorageLike = {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, stored) => { values.set(key, stored); },
      removeItem: (key) => { values.delete(key); },
    };
    const configured = addCompsPeer(defaultCompsConfig(), "MSFT", "AAPL");
    writeCompsPreference(storage, "AAPL", configured);
    assert.deepEqual(readCompsPreference(storage, "AAPL").peers, ["MSFT"]);
    assert.deepEqual(readCompsPreference(storage, "MSFT").peers, []);
    resetCompsPreference(storage, "AAPL");
    assert.deepEqual(readCompsPreference(storage, "AAPL"), defaultCompsConfig());
  });

  it("bounds concurrent work, preserves order, and isolates failures", async () => {
    let active = 0;
    let maximum = 0;
    const results = await mapWithConcurrency([1, 2, 3, 4, 5], 2, async (item) => {
      active += 1;
      maximum = Math.max(maximum, active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active -= 1;
      if (item === 3) throw new Error("unavailable");
      return item * 2;
    });
    assert.equal(maximum, 2);
    assert.deepEqual(results.map((result) => result.status), ["fulfilled", "fulfilled", "rejected", "fulfilled", "fulfilled"]);
    assert.equal(results[4].status === "fulfilled" ? results[4].value : null, 10);
  });

  it("warns without blocking a mixed issuer group", () => {
    const warning = mixedPeerGroupWarning(company("TARGET"), [company("BANK", {}, "bank")]);
    assert.match(warning ?? "", /mixes issuer classifications/);
  });
});
