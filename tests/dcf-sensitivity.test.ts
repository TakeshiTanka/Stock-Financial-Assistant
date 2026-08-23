import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classifyCompany } from "../lib/valuation/classification";
import { runDcf } from "../lib/valuation/dcf";
import { buildScenarios } from "../lib/valuation/scenarios";
import { buildDcfSensitivityMatrix } from "../lib/valuation/sensitivity";
import type { DcfAnchor, DcfAssumptions, ScenarioId, YearAssumptions } from "../lib/valuation/types";

const operatingClassification = classifyCompany({
  cik: "0000000000",
  ticker: "TEST",
  name: "Test Corp",
  sic: "3571",
  sicDescription: "Electronic Computers",
});

const year = (overrides: Partial<YearAssumptions> = {}): YearAssumptions => ({
  revenueGrowth: 0.08,
  operatingMargin: 0.2,
  taxRate: 0.24,
  daPctRevenue: 0.04,
  capexPctRevenue: 0.05,
  nwcPctRevenueChange: 0.08,
  ...overrides,
});

const anchor = (overrides: Partial<DcfAnchor> = {}): DcfAnchor => ({
  ticker: "TEST",
  companyName: "Test Corp",
  baseRevenue: 2_000_000_000,
  baseFiscalYear: 2025,
  basePeriodEnd: "2025-12-31",
  netDebt: 250_000_000,
  totalDebt: 500_000_000,
  cashAndInvestments: 250_000_000,
  balanceSheetDate: "2025-12-31",
  balanceSheetForm: "10-K",
  priceDate: "2026-01-15",
  minorityInterest: 25_000_000,
  dilutedShares: 100_000_000,
  dilutedSharesBasis: "weightedAverageDiluted",
  sharesResolution: {
    value: 100_000_000,
    basis: "weightedAverageDiluted",
    source: "reported",
    asOf: "2025-12-31",
    period: "2025",
    rationale: "test fixture",
  },
  currentSharesOutstanding: 100_000_000,
  currentPrice: 25,
  classification: operatingClassification,
  isFinancialSector: false,
  sicDescription: "Electronic Computers",
  ...overrides,
});

const assumptions = (overrides: Partial<DcfAssumptions> = {}): DcfAssumptions => ({
  years: Array.from({ length: 5 }, () => year()),
  wacc: 0.09,
  waccMode: "custom",
  terminalGrowth: 0.025,
  terminalMethod: "perpetuityGrowth",
  exitMultiple: 10,
  ...overrides,
});

function available(
  result: ReturnType<typeof buildDcfSensitivityMatrix>,
) {
  assert.equal(result.available, true, result.available ? undefined : result.reason);
  if (!result.available) throw new Error("unreachable");
  return result;
}

function dcfPrice(modelAnchor: DcfAnchor, modelAssumptions: DcfAssumptions): number {
  const outcome = runDcf(modelAnchor, modelAssumptions);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) throw new Error("unreachable");
  return outcome.result.impliedSharePrice;
}

function closeTo(actual: number, expected: number, tolerance = 1e-10) {
  const drift = Math.abs(actual - expected) / (Math.abs(expected) || 1);
  assert.ok(drift <= tolerance, `${actual} did not reconcile with ${expected}`);
}

describe("DCF sensitivity center reconciliation", () => {
  const scenarios = buildScenarios(year(), 5, { baseWacc: 0.09, waccMode: "custom" });

  for (const id of ["bear", "base", "bull"] as ScenarioId[]) {
    it(`${id} center equals the canonical scenario DCF`, () => {
      const scenario = scenarios[id];
      const matrix = available(buildDcfSensitivityMatrix(anchor(), scenario.assumptions, { scenarioId: id }));
      assert.equal(matrix.center.state, "valid");
      closeTo(matrix.center.detail!.impliedSharePrice, dcfPrice(anchor(), scenario.assumptions));
      assert.equal(matrix.center.wacc, scenario.assumptions.wacc);
      assert.equal(matrix.center.terminalAssumption, scenario.assumptions.terminalGrowth);
    });
  }

  it("does not mutate any Bear, Base, or Bull assumption", () => {
    const before = structuredClone(scenarios);
    for (const id of ["bear", "base", "bull"] as ScenarioId[]) {
      buildDcfSensitivityMatrix(anchor(), scenarios[id].assumptions, { scenarioId: id, size: 7 });
    }
    assert.deepEqual(scenarios, before);
  });

  it("centers on a custom WACC without substituting the calculated rate", () => {
    const custom = assumptions({ wacc: 0.113, waccMode: "custom" });
    const matrix = available(buildDcfSensitivityMatrix(anchor(), custom));
    assert.equal(matrix.wacc.values[matrix.wacc.centerIndex], 0.113);
  });
});

describe("DCF sensitivity matrix semantics", () => {
  it("defaults to a deterministic 5 by 5 matrix", () => {
    const matrix = available(buildDcfSensitivityMatrix(anchor(), assumptions()));
    assert.equal(matrix.rows.length, 5);
    assert.equal(matrix.rows.every((row) => row.length === 5), true);
    assert.equal(matrix.range?.validCells, 25);
  });

  it("supports a deterministic 7 by 7 matrix", () => {
    const matrix = available(buildDcfSensitivityMatrix(anchor(), assumptions(), { size: 7 }));
    assert.equal(matrix.rows.length, 7);
    assert.equal(matrix.rows.every((row) => row.length === 7), true);
  });

  it("distinguishes valid, equal-spread, and inverted-spread cells", () => {
    const matrix = available(buildDcfSensitivityMatrix(
      anchor(),
      assumptions({ wacc: 0.07, terminalGrowth: 0.06 }),
      { waccStep: 0.005, growthStep: 0.005 },
    ));
    const cells = matrix.rows.flat();
    assert.ok(cells.some((cell) => cell.wacc > cell.terminalAssumption && cell.state === "valid"));
    assert.ok(cells.some((cell) => cell.wacc === cell.terminalAssumption && cell.state === "invalid"));
    assert.ok(cells.some((cell) => cell.wacc < cell.terminalAssumption && cell.state === "invalid"));
    assert.equal(cells.some((cell) => cell.detail && !Number.isFinite(cell.detail.impliedSharePrice)), false);
  });

  it("excludes invalid cells from sensitivity range statistics", () => {
    const matrix = available(buildDcfSensitivityMatrix(
      anchor(),
      assumptions({ wacc: 0.07, terminalGrowth: 0.06 }),
    ));
    assert.ok(matrix.range);
    assert.ok(matrix.range!.validCells < 25);
    assert.ok(matrix.range!.low <= matrix.range!.median);
    assert.ok(matrix.range!.median <= matrix.range!.high);
  });

  it("keeps missing current price separate from valuation availability", () => {
    const matrix = available(buildDcfSensitivityMatrix(anchor({ currentPrice: null }), assumptions()));
    assert.equal(matrix.center.detail?.upside, null);
    assert.ok(Number.isFinite(matrix.center.detail!.impliedSharePrice));
  });
});

describe("exit-multiple sensitivity", () => {
  it("reconciles the center to the canonical exit-multiple DCF", () => {
    const exit = assumptions({ terminalMethod: "exitMultiple", exitMultiple: 12 });
    const matrix = available(buildDcfSensitivityMatrix(anchor(), exit));
    assert.equal(matrix.terminalMethod, "exitMultiple");
    assert.equal(matrix.center.terminalAssumption, 12);
    closeTo(matrix.center.detail!.impliedSharePrice, dcfPrice(anchor(), exit));
  });

  it("increases value as the exit multiple rises", () => {
    const matrix = available(buildDcfSensitivityMatrix(
      anchor(),
      assumptions({ terminalMethod: "exitMultiple", exitMultiple: 10 }),
    ));
    const centerRow = matrix.rows[matrix.wacc.centerIndex].map((cell) => cell.detail!.impliedSharePrice);
    for (let index = 1; index < centerRow.length; index++) assert.ok(centerRow[index] > centerRow[index - 1]);
  });

  it("withholds an exit-multiple matrix when terminal EBITDA is non-positive", () => {
    const negative = assumptions({
      terminalMethod: "exitMultiple",
      years: Array.from({ length: 5 }, () => year({ operatingMargin: -0.1, daPctRevenue: 0 })),
    });
    const matrix = buildDcfSensitivityMatrix(anchor(), negative);
    assert.equal(matrix.available, false);
    if (matrix.available) throw new Error("unreachable");
    assert.equal(matrix.state, "notMeaningful");
  });
});

describe("canonical EV to equity bridge in sensitivity", () => {
  it("subtracts positive net debt and adds net cash without flooring it", () => {
    const debt = available(buildDcfSensitivityMatrix(anchor({ netDebt: 300_000_000 }), assumptions())).center.detail!;
    const zero = available(buildDcfSensitivityMatrix(anchor({ netDebt: 0 }), assumptions())).center.detail!;
    const cash = available(buildDcfSensitivityMatrix(anchor({ netDebt: -300_000_000 }), assumptions())).center.detail!;
    closeTo(zero.equityValue - debt.equityValue, 300_000_000);
    closeTo(cash.equityValue - zero.equityValue, 300_000_000);
    assert.ok(cash.impliedSharePrice > zero.impliedSharePrice);
  });

  it("subtracts noncontrolling interests in every cell", () => {
    const noNci = available(buildDcfSensitivityMatrix(anchor({ minorityInterest: 0 }), assumptions())).center.detail!;
    const withNci = available(buildDcfSensitivityMatrix(anchor({ minorityInterest: 125_000_000 }), assumptions())).center.detail!;
    closeTo(noNci.equityValue - withNci.equityValue, 125_000_000);
  });

  it("withholds sensitivity when canonical net debt is missing", () => {
    const matrix = buildDcfSensitivityMatrix(anchor({ netDebt: null }), assumptions());
    assert.equal(matrix.available, false);
    if (matrix.available) throw new Error("unreachable");
    assert.equal(matrix.state, "missing");
  });

  it("withholds sensitivity when diluted shares are missing", () => {
    const matrix = buildDcfSensitivityMatrix(anchor({ dilutedShares: null }), assumptions());
    assert.equal(matrix.available, false);
    if (matrix.available) throw new Error("unreachable");
    assert.equal(matrix.state, "missing");
  });
});

describe("issuer applicability", () => {
  it("withholds industrial sensitivity for banks", () => {
    const classification = classifyCompany({ cik: "1", ticker: "BANK", name: "Bank", sic: "6022" });
    const matrix = buildDcfSensitivityMatrix(anchor({ classification, isFinancialSector: true }), assumptions());
    assert.equal(matrix.available, false);
    if (matrix.available) throw new Error("unreachable");
    assert.equal(matrix.state, "notApplicable");
  });

  it("preserves the platform's REIT DCF limitation", () => {
    const classification = classifyCompany({ cik: "2", ticker: "REIT", name: "REIT", sic: "6798" });
    const matrix = buildDcfSensitivityMatrix(anchor({ classification, isFinancialSector: true }), assumptions());
    assert.equal(matrix.available, false);
    if (matrix.available) throw new Error("unreachable");
    assert.equal(matrix.state, "notApplicable");
  });
});
