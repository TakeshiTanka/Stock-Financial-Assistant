import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QuarterlyFinancials } from "../components/QuarterlyFinancials";
import { buildQuarterlyMetricLineage } from "../lib/quarterly-lineage";
import {
  buildQuarterlyCompanyFinancials,
  quarterlyObservationCounts,
} from "../lib/quarterly";
import { buildDerivedFactLineage } from "../lib/provenance";
import { normalizeCompanyFacts, type CompanyFacts, type RawFact } from "../lib/sec/normalize";
import { legacyQuarterlyFallback } from "../lib/sec/company";
import { buildSeriesCatalog } from "../lib/studio-data";
import type { Financials } from "../lib/types";

interface FixtureOptions {
  directRevenueQ2?: boolean;
  directRevenueQ3?: boolean;
  capex?: boolean;
}

function duration(
  val: number,
  start: string,
  end: string,
  form: "10-Q" | "10-K",
  fy: number,
  fp: "Q1" | "Q2" | "Q3" | "FY",
  accn: string,
  filed: string,
): RawFact {
  return { val, start, end, form, fy, fp, accn, filed };
}

function instant(
  val: number,
  end: string,
  form: "10-Q" | "10-K",
  fy: number,
  fp: "Q1" | "Q2" | "Q3" | "FY",
  accn: string,
  filed: string,
): RawFact {
  return { val, end, form, fy, fp, accn, filed };
}

function syntheticFacts(options: FixtureOptions = {}): CompanyFacts {
  const directQ2 = options.directRevenueQ2 ?? true;
  const directQ3 = options.directRevenueQ3 ?? true;
  const revenue: RawFact[] = [
    duration(300, "2023-01-01", "2023-12-31", "10-K", 2023, "FY", "K23", "2024-02-01"),
    duration(80, "2024-01-01", "2024-03-31", "10-Q", 2024, "Q1", "Q124", "2024-05-01"),
    duration(90, "2024-04-01", "2024-06-30", "10-Q", 2024, "Q2", "Q224", "2024-08-01"),
    duration(170, "2024-01-01", "2024-06-30", "10-Q", 2024, "Q2", "Q224", "2024-08-01"),
    duration(95, "2024-07-01", "2024-09-30", "10-Q", 2024, "Q3", "Q324", "2024-11-01"),
    duration(265, "2024-01-01", "2024-09-30", "10-Q", 2024, "Q3", "Q324", "2024-11-01"),
    duration(370, "2024-01-01", "2024-12-31", "10-K", 2024, "FY", "K24", "2025-02-01"),
    duration(100, "2025-01-01", "2025-03-31", "10-Q", 2025, "Q1", "Q125", "2025-05-01"),
    ...(directQ2
      ? [duration(110, "2025-04-01", "2025-06-30", "10-Q", 2025, "Q2", "Q225", "2025-08-01")]
      : []),
    duration(210, "2025-01-01", "2025-06-30", "10-Q", 2025, "Q2", "Q225", "2025-08-01"),
    ...(directQ3
      ? [duration(120, "2025-07-01", "2025-09-30", "10-Q", 2025, "Q3", "Q325", "2025-11-01")]
      : []),
    duration(330, "2025-01-01", "2025-09-30", "10-Q", 2025, "Q3", "Q325", "2025-11-01"),
    duration(460, "2025-01-01", "2025-12-31", "10-K", 2025, "FY", "K25", "2026-02-01"),
  ];

  const netIncome = [
    duration(30, "2023-01-01", "2023-12-31", "10-K", 2023, "FY", "K23", "2024-02-01"),
    duration(8, "2024-01-01", "2024-03-31", "10-Q", 2024, "Q1", "Q124", "2024-05-01"),
    duration(9, "2024-04-01", "2024-06-30", "10-Q", 2024, "Q2", "Q224", "2024-08-01"),
    duration(10, "2024-07-01", "2024-09-30", "10-Q", 2024, "Q3", "Q324", "2024-11-01"),
    duration(40, "2024-01-01", "2024-12-31", "10-K", 2024, "FY", "K24", "2025-02-01"),
    duration(10, "2025-01-01", "2025-03-31", "10-Q", 2025, "Q1", "Q125", "2025-05-01"),
    duration(11, "2025-04-01", "2025-06-30", "10-Q", 2025, "Q2", "Q225", "2025-08-01"),
    duration(21, "2025-01-01", "2025-06-30", "10-Q", 2025, "Q2", "Q225", "2025-08-01"),
    duration(12, "2025-07-01", "2025-09-30", "10-Q", 2025, "Q3", "Q325", "2025-11-01"),
    duration(33, "2025-01-01", "2025-09-30", "10-Q", 2025, "Q3", "Q325", "2025-11-01"),
    duration(50, "2025-01-01", "2025-12-31", "10-K", 2025, "FY", "K25", "2026-02-01"),
  ];

  const eps = [
    duration(1, "2025-01-01", "2025-03-31", "10-Q", 2025, "Q1", "Q125", "2025-05-01"),
    duration(1.1, "2025-04-01", "2025-06-30", "10-Q", 2025, "Q2", "Q225", "2025-08-01"),
    duration(2.1, "2025-01-01", "2025-06-30", "10-Q", 2025, "Q2", "Q225", "2025-08-01"),
    duration(1.2, "2025-07-01", "2025-09-30", "10-Q", 2025, "Q3", "Q325", "2025-11-01"),
    duration(3.3, "2025-01-01", "2025-09-30", "10-Q", 2025, "Q3", "Q325", "2025-11-01"),
    duration(4.6, "2025-01-01", "2025-12-31", "10-K", 2025, "FY", "K25", "2026-02-01"),
  ];

  const ocf = [
    duration(25, "2025-01-01", "2025-03-31", "10-Q", 2025, "Q1", "Q125", "2025-05-01"),
    duration(55, "2025-01-01", "2025-06-30", "10-Q", 2025, "Q2", "Q225", "2025-08-01"),
    duration(90, "2025-01-01", "2025-09-30", "10-Q", 2025, "Q3", "Q325", "2025-11-01"),
    duration(130, "2025-01-01", "2025-12-31", "10-K", 2025, "FY", "K25", "2026-02-01"),
  ];
  const capex = [
    duration(5, "2025-01-01", "2025-03-31", "10-Q", 2025, "Q1", "Q125", "2025-05-01"),
    duration(11, "2025-01-01", "2025-06-30", "10-Q", 2025, "Q2", "Q225", "2025-08-01"),
    duration(18, "2025-01-01", "2025-09-30", "10-Q", 2025, "Q3", "Q325", "2025-11-01"),
    duration(26, "2025-01-01", "2025-12-31", "10-K", 2025, "FY", "K25", "2026-02-01"),
  ];

  const balance = (base: number) => [
    instant(base, "2025-03-31", "10-Q", 2025, "Q1", "Q125", "2025-05-01"),
    instant(base + 1, "2025-06-30", "10-Q", 2025, "Q2", "Q225", "2025-08-01"),
    instant(base + 2, "2025-09-30", "10-Q", 2025, "Q3", "Q325", "2025-11-01"),
    instant(base + 3, "2025-12-31", "10-K", 2025, "FY", "K25", "2026-02-01"),
  ];

  const entry = (unit: string, values: RawFact[]) => ({ units: { [unit]: values } });
  return {
    cik: 1,
    entityName: "Quarterly Test Co",
    facts: {
      "us-gaap": {
        RevenueFromContractWithCustomerExcludingAssessedTax: entry("USD", revenue),
        NetIncomeLoss: entry("USD", netIncome),
        EarningsPerShareBasic: entry("USD/shares", eps),
        EarningsPerShareDiluted: entry("USD/shares", eps),
        NetCashProvidedByUsedInOperatingActivities: entry("USD", ocf),
        ...(options.capex === false
          ? {}
          : { PaymentsToAcquirePropertyPlantAndEquipment: entry("USD", capex) }),
        CashAndCashEquivalentsAtCarryingValue: entry("USD", balance(50)),
        ShortTermInvestments: entry("USD", balance(10)),
        NotesPayable: entry("USD", balance(20)),
        Assets: entry("USD", balance(200)),
        Liabilities: entry("USD", balance(120)),
        StockholdersEquity: entry("USD", balance(80)),
      },
    },
  };
}

function financials(options: FixtureOptions = {}): Financials {
  const normalized = normalizeCompanyFacts(syntheticFacts(options));
  return {
    profile: { cik: "1", ticker: "TEST", name: "Quarterly Test Co" },
    ...normalized,
    fetchedAt: "2026-02-01T00:00:00Z",
  };
}

describe("quarterly standalone resolution", () => {
  it("prefers directly reported Q1, Q2, and Q3 values", () => {
    const fin = financials();
    for (const [key, value] of [["2025-Q1", 100], ["2025-Q2", 110], ["2025-Q3", 120]] as const) {
      const fact = fin.facts.revenue?.[`Q:${key}`];
      assert.equal(fact?.value, value);
      assert.equal(fact?.derived, false);
    }
  });

  it("derives Q2 from 6M YTD less Q1 when the standalone fact is absent", () => {
    const fact = financials({ directRevenueQ2: false }).facts.revenue?.["Q:2025-Q2"];
    assert.equal(fact?.value, 110);
    assert.equal(fact?.derivation?.method, "ytdDifference");
    assert.deepEqual(fact?.derivation?.inputs.map((input) => input.value), [210, 100]);
  });

  it("derives Q3 from 9M YTD less 6M YTD", () => {
    const fact = financials({ directRevenueQ3: false }).facts.revenue?.["Q:2025-Q3"];
    assert.equal(fact?.value, 120);
    assert.equal(fact?.derivation?.method, "ytdDifference");
    assert.deepEqual(fact?.derivation?.inputs.map((input) => input.value), [330, 210]);
  });

  it("derives Q4 from full fiscal year less nine months YTD", () => {
    const fact = financials().facts.revenue?.["Q:2025-Q4"];
    assert.equal(fact?.value, 130);
    assert.equal(fact?.derivation?.method, "fiscalYearLessYtd");
    assert.equal(fact?.derivation?.formula, "Full fiscal year - nine months YTD");
    assert.deepEqual(fact?.derivation?.inputs.map((input) => input.value), [460, 330]);
  });

  it("refuses Q4 derivation when fiscal-year starts are incompatible", () => {
    const raw = syntheticFacts();
    const facts = raw.facts["us-gaap"].RevenueFromContractWithCustomerExcludingAssessedTax.units.USD;
    const nineMonths = facts.find((fact) => fact.end === "2025-09-30" && fact.start === "2025-01-01" && fact.val === 330)!;
    nineMonths.start = "2025-01-02";
    assert.equal(normalizeCompanyFacts(raw).facts.revenue?.["Q:2025-Q4"], undefined);
  });

  it("does not mix normalized concepts to manufacture a Q4", () => {
    const raw = syntheticFacts();
    const primary = raw.facts["us-gaap"].RevenueFromContractWithCustomerExcludingAssessedTax.units.USD;
    const nineMonths = primary.find((fact) => fact.end === "2025-09-30" && fact.val === 330)!;
    raw.facts["us-gaap"].Revenues = { units: { USD: [nineMonths] } };
    raw.facts["us-gaap"].RevenueFromContractWithCustomerExcludingAssessedTax.units.USD = primary.filter(
      (fact) => fact !== nineMonths,
    );
    assert.equal(normalizeCompanyFacts(raw).facts.revenue?.["Q:2025-Q4"], undefined);
  });

  it("does not mix units to manufacture a Q4", () => {
    const raw = syntheticFacts();
    const units = raw.facts["us-gaap"].RevenueFromContractWithCustomerExcludingAssessedTax.units;
    const nineMonths = units.USD.find((fact) => fact.end === "2025-09-30" && fact.val === 330)!;
    units.USD = units.USD.filter((fact) => fact !== nineMonths);
    units.EUR = [nineMonths];
    assert.equal(normalizeCompanyFacts(raw).facts.revenue?.["Q:2025-Q4"], undefined);
  });

  it("keeps the original filing when a later duplicate restates the quarter", () => {
    const raw = syntheticFacts();
    const values = raw.facts["us-gaap"].RevenueFromContractWithCustomerExcludingAssessedTax.units.USD;
    values.push(duration(999, "2025-04-01", "2025-06-30", "10-Q", 2025, "Q2", "Q225A", "2025-09-01"));
    assert.equal(normalizeCompanyFacts(raw).facts.revenue?.["Q:2025-Q2"]?.value, 110);
  });
});

describe("quarterly EPS and cash flow", () => {
  it("uses directly reported quarterly EPS and never subtracts YTD EPS", () => {
    const fin = financials();
    assert.equal(fin.facts.epsDiluted?.["Q:2025-Q2"]?.value, 1.1);
    assert.equal(fin.facts.epsDiluted?.["Q:2025-Q3"]?.value, 1.2);
    assert.equal(fin.facts.epsDiluted?.["Q:2025-Q4"], undefined);
  });

  it("derives standalone OCF and CapEx through Q4", () => {
    const fin = financials();
    assert.deepEqual(
      ["Q1", "Q2", "Q3", "Q4"].map((q) => fin.facts.operatingCashFlow?.[`Q:2025-${q}`]?.value),
      [25, 30, 35, 40],
    );
    assert.deepEqual(
      ["Q1", "Q2", "Q3", "Q4"].map((q) => fin.facts.capex?.[`Q:2025-${q}`]?.value),
      [5, 6, 7, 8],
    );
  });

  it("withholds quarterly FCF when CapEx is missing", () => {
    const model = buildQuarterlyCompanyFinancials(financials({ capex: false }), [], { limit: 4 });
    assert.ok(model.series.freeCashFlow.values.every((point) => point.value === null));
  });

  it("split-adjusts analytical EPS without changing the reported fact", () => {
    const fin = financials();
    const reported = fin.facts.epsDiluted?.["Q:2025-Q1"]?.value;
    const model = buildQuarterlyCompanyFinancials(
      fin,
      [{ date: "2025-06-01", numerator: 2, denominator: 1, factor: 2, source: "test" }],
      { limit: 4 },
    );
    assert.equal(reported, 1);
    assert.equal(model.series.dilutedEpsAdjusted.values[0].value, 0.5);
    assert.equal(fin.facts.epsDiluted?.["Q:2025-Q1"]?.value, 1);
  });
});

describe("quarterly analytical model", () => {
  it("uses fiscal quarter identity for YoY and sequential comparisons", () => {
    const model = buildQuarterlyCompanyFinancials(financials(), [], { limit: 8 });
    const q1 = model.quarters.findIndex((quarter) => quarter.key === "2025-Q1");
    const q2 = model.quarters.findIndex((quarter) => quarter.key === "2025-Q2");
    assert.equal(model.series.revenueYoy.values[q1].value, 0.25);
    assert.ok(Math.abs((model.series.revenueQoq.values[q2].value ?? 0) - 0.1) < 1e-12);
  });

  it("withholds growth for zero, negative, and missing comparison bases", () => {
    const fin = financials();
    fin.facts.revenue!["Q:2024-Q1"].value = 0;
    fin.facts.revenue!["Q:2024-Q2"].value = -1;
    delete fin.facts.revenue!["Q:2024-Q3"];
    const model = buildQuarterlyCompanyFinancials(fin, [], { limit: 8 });
    for (const key of ["2025-Q1", "2025-Q2", "2025-Q3"]) {
      const index = model.quarters.findIndex((quarter) => quarter.key === key);
      assert.equal(model.series.revenueYoy.values[index].value, null);
    }
  });

  it("calculates margins only from aligned standalone-quarter values", () => {
    const model = buildQuarterlyCompanyFinancials(financials(), [], { limit: 4 });
    const latest = model.series.netMargin.values.at(-1);
    assert.equal(latest?.value, 17 / 130);
    assert.equal(latest?.status, "derived");
  });

  it("resolves cash, debt, and net debt from the same quarter end", () => {
    const model = buildQuarterlyCompanyFinancials(financials(), [], { limit: 4 });
    assert.deepEqual(model.series.totalDebt.values.map((point) => point.value), [20, 21, 22, 23]);
    assert.deepEqual(model.series.netDebt.values.map((point) => point.value), [-40, -41, -42, -43]);
  });

  it("keeps missing debt distinct from known zero debt", () => {
    const fin = financials();
    fin.facts.totalDebt = undefined;
    const model = buildQuarterlyCompanyFinancials(fin, [], { limit: 4 });
    assert.deepEqual(model.series.totalDebt.values.map((point) => point.value), [0, 0, 0, 0]);
    fin.facts.totalAssets = undefined;
    const opaque = buildQuarterlyCompanyFinancials(fin, [], { limit: 4 });
    assert.ok(opaque.series.totalDebt.values.every((point) => point.value === null));
  });

  it("reports direct, derived, and missing observation counts", () => {
    const counts = quarterlyObservationCounts(
      buildQuarterlyCompanyFinancials(financials(), [], { limit: 4 }),
    );
    assert.ok(counts.direct > 0);
    assert.ok(counts.derived > 0);
    assert.ok(counts.missing > 0);
  });
});

describe("quarterly provenance", () => {
  it("exposes both reported source facts for a derived Q4", () => {
    const fin = financials();
    const fact = fin.facts.revenue?.["Q:2025-Q4"];
    assert.ok(fact);
    const lineage = buildDerivedFactLineage("Revenue", "revenue", fact, { cik: "1" });
    assert.equal(lineage?.formula, "Full fiscal year - nine months YTD");
    assert.deepEqual(lineage?.inputs.map((input) => input.value), [460, 330]);
    assert.ok(lineage?.inputs.every((input) => input.accession));
  });

  it("traces quarterly growth to current and prior fiscal-quarter revenue", () => {
    const fin = financials();
    const period = fin.quarterly.find((quarter) => quarter.key === "2025-Q1")!;
    const lineage = buildQuarterlyMetricLineage(fin, [], "revenueYoy", period);
    assert.equal(lineage.value, 0.25);
    assert.deepEqual(lineage.inputs.map((input) => input.period), ["2025-Q1", "2024-Q1"]);
  });
});

describe("quarterly consumers", () => {
  it("withholds legacy derived quarters that lack structured lineage", () => {
    const fin = financials();
    const q4 = fin.facts.revenue?.["Q:2025-Q4"];
    assert.ok(q4);
    const legacy: Financials = {
      ...fin,
      facts: {
        ...fin.facts,
        revenue: {
          ...fin.facts.revenue,
          "Q:2025-Q4": { ...q4, derivation: undefined },
        },
      },
    };
    const fallback = legacyQuarterlyFallback(legacy);
    assert.equal(fallback.facts.revenue?.["Q:2025-Q4"], undefined);
    assert.equal(fallback.facts.revenue?.["Q:2025-Q1"]?.value, 100);
    assert.equal(fallback.facts.revenue?.["2025"]?.value, 460);
    assert.equal(fallback.stale, true);
  });

  it("feeds Chart Studio true quarterly YoY and QoQ series", () => {
    const fin = financials();
    const catalog = buildSeriesCatalog(fin, []);
    const q1 = catalog.quarterlyPeriods.indexOf("2025-Q1");
    const yoy = catalog.entries.find((entry) => entry.key === "metric:revenueGrowth");
    const qoq = catalog.entries.find((entry) => entry.key === "quarterly:revenueQoq");
    assert.equal(yoy?.quarterly[q1], 0.25);
    assert.equal(qoq?.quarterly[q1], 100 / 105 - 1);
  });

  it("renders a semantic quarterly document with derived-quarter disclosure", () => {
    const model = buildQuarterlyCompanyFinancials(financials(), [], { limit: 4 });
    const html = renderToStaticMarkup(React.createElement(QuarterlyFinancials, { model }));
    assert.match(html, /Income Statement/);
    assert.match(html, /aria-label="Income Statement, quarterly"/);
    assert.match(html, /data-pv-mark="D"/);
    assert.match(html, /Full|derived standalone quarter/i);
  });
});
