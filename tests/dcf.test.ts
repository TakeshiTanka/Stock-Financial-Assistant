/**
 * DCF engine tests.
 *
 * The engine is pure, so these need no fixtures and no network. The first suite
 * checks the arithmetic against a model computed by hand; the rest pin the edge
 * cases that make valuation engines quietly wrong — negative EBIT, net cash,
 * missing share counts, and a terminal growth rate at or above the discount rate.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { impliedPriceFor, runDcf } from "../lib/valuation/dcf";
import { clamp, deriveDefaults, median } from "../lib/valuation/inputs";
import { buildScenarios, expandYears } from "../lib/valuation/scenarios";
import { buildSensitivityGrid } from "../lib/valuation/sensitivity";
import type { DcfAnchor, DcfAssumptions, HistoricalYear, YearAssumptions } from "../lib/valuation/types";

/* ------------------------------------------------------------------ helpers */

const anchor = (overrides: Partial<DcfAnchor> = {}): DcfAnchor => ({
  ticker: "TEST",
  companyName: "Test Corp",
  baseRevenue: 1_000_000_000,
  baseFiscalYear: 2025,
  basePeriodEnd: "2025-12-31",
  netDebt: 200_000_000,
  totalDebt: 500_000_000,
  cashAndInvestments: 300_000_000,
  minorityInterest: 0,
  dilutedShares: 100_000_000,
  currentPrice: 50,
  isFinancialSector: false,
  sicDescription: "Test",
  ...overrides,
});

const flatYear = (overrides: Partial<YearAssumptions> = {}): YearAssumptions => ({
  revenueGrowth: 0.1,
  operatingMargin: 0.2,
  taxRate: 0.25,
  daPctRevenue: 0.05,
  capexPctRevenue: 0.06,
  nwcPctRevenueChange: 0.1,
  ...overrides,
});

const assumptions = (overrides: Partial<DcfAssumptions> = {}): DcfAssumptions => ({
  years: Array.from({ length: 5 }, () => flatYear()),
  wacc: 0.1,
  terminalGrowth: 0.02,
  ...overrides,
});

function expectOk(outcome: ReturnType<typeof runDcf>) {
  assert.equal(outcome.ok, true, `expected a model, got missing inputs`);
  if (!outcome.ok) throw new Error("unreachable");
  return outcome.result;
}

const closeTo = (actual: number, expected: number, tolerance = 1e-6) => {
  const drift = Math.abs(actual - expected) / (Math.abs(expected) || 1);
  assert.ok(
    drift < tolerance,
    `expected ${expected.toLocaleString()}, got ${actual.toLocaleString()} (${(drift * 100).toFixed(6)}% off)`,
  );
};

/* ------------------------------------------------------------ the arithmetic */

describe("DCF arithmetic, checked by hand", () => {
  /*
   * Worked independently of the implementation:
   *
   *   Base revenue 1,000.00M, 10% growth, 20% EBIT margin, 25% tax,
   *   D&A 5% of revenue, capex 6% of revenue, ΔNWC 10% of incremental revenue,
   *   WACC 10%, terminal growth 2%.
   *
   *   Yr1 revenue 1,100.00  EBIT 220.00  tax 55.00  NOPAT 165.00
   *       D&A 55.00  capex 66.00  ΔNWC 10.00     UFCF 144.00
   *   Yr2 revenue 1,210.00  EBIT 242.00  tax 60.50  NOPAT 181.50
   *       D&A 60.50  capex 72.60  ΔNWC 11.00     UFCF 158.40
   *   Yr3 revenue 1,331.00                        UFCF 174.24
   *   Yr4 revenue 1,464.10                        UFCF 191.664
   *   Yr5 revenue 1,610.51                        UFCF 210.8304
   *
   *   PV = 144/1.1 + 158.4/1.1^2 + 174.24/1.1^3 + 191.664/1.1^4 + 210.8304/1.1^5
   *      = 130.909091 × 5
   *      = 654.545455        (each term is identical: UFCF grows exactly 10%)
   *
   *   TV  = 210.8304 × 1.02 / (0.10 − 0.02) = 215.047008 / 0.08 = 2,688.0876
   *   PV(TV) = 2,688.0876 / 1.1^5 = 1,669.090909
   *   EV  = 654.545455 + 1,669.090909 = 2,323.636364
   *   Equity = 2,323.636364 − 200 = 2,123.636364
   *   Implied = 2,123.636364M / 100M shares = $21.2364
   *   Upside  = 21.2364 / 50 − 1 = −57.53%
   */
  const result = expectOk(runDcf(anchor(), assumptions()));

  it("projects the first year", () => {
    const y1 = result.forecast[0];
    closeTo(y1.revenue, 1_100_000_000);
    closeTo(y1.ebit, 220_000_000);
    closeTo(y1.taxes, 55_000_000);
    closeTo(y1.nopat, 165_000_000);
    closeTo(y1.da, 55_000_000);
    closeTo(y1.capex, 66_000_000);
    closeTo(y1.changeInNwc, 10_000_000);
    closeTo(y1.ufcf, 144_000_000);
  });

  it("discounts at end-of-year", () => {
    closeTo(result.forecast[0].discountFactor, 1 / 1.1);
    closeTo(result.forecast[4].discountFactor, 1 / Math.pow(1.1, 5));
    closeTo(result.forecast[0].pvUfcf, 130_909_090.909091, 1e-9);
  });

  it("sums the forecast present value", () => {
    closeTo(result.pvOfForecast, 654_545_454.545455, 1e-9);
  });

  it("capitalizes the terminal value on Gordon Growth", () => {
    closeTo(result.terminalValue, 2_688_087_600, 1e-9);
    closeTo(result.pvOfTerminalValue, 1_669_090_909.0909, 1e-9);
  });

  it("bridges enterprise value to an implied share price", () => {
    closeTo(result.enterpriseValue, 2_323_636_363.6364, 1e-9);
    closeTo(result.equityValue, 2_123_636_363.6364, 1e-9);
    closeTo(result.impliedSharePrice, 21.23636364, 1e-8);
  });

  it("computes upside against the current price", () => {
    closeTo(result.upside!, -0.57527273, 1e-7);
  });

  it("reports the terminal value's share of enterprise value", () => {
    closeTo(result.terminalValueShare, 0.71830986, 1e-7);
  });
});

/* --------------------------------------------------------------- edge cases */

describe("missing inputs are surfaced, never defaulted", () => {
  it("blocks when diluted shares are absent", () => {
    const outcome = runDcf(anchor({ dilutedShares: null }), assumptions());
    assert.equal(outcome.ok, false);
    if (outcome.ok) throw new Error("unreachable");
    assert.ok(outcome.missing.some((m) => m.field === "dilutedShares"));
  });

  it("blocks on a zero share count rather than dividing by it", () => {
    const outcome = runDcf(anchor({ dilutedShares: 0 }), assumptions());
    assert.equal(outcome.ok, false);
  });

  it("blocks when base revenue is absent", () => {
    const outcome = runDcf(anchor({ baseRevenue: null }), assumptions());
    assert.equal(outcome.ok, false);
    if (outcome.ok) throw new Error("unreachable");
    assert.ok(outcome.missing.some((m) => m.field === "baseRevenue"));
  });

  it("blocks when net debt is unknown instead of assuming zero", () => {
    // A company with no debt data is not a company with no debt.
    const outcome = runDcf(anchor({ netDebt: null }), assumptions());
    assert.equal(outcome.ok, false);
    if (outcome.ok) throw new Error("unreachable");
    assert.ok(outcome.missing.some((m) => m.field === "netDebt"));
  });

  it("reports every missing input at once", () => {
    const outcome = runDcf(
      anchor({ dilutedShares: null, baseRevenue: null, netDebt: null }),
      assumptions(),
    );
    assert.equal(outcome.ok, false);
    if (outcome.ok) throw new Error("unreachable");
    assert.ok(outcome.missing.length >= 3, `got ${outcome.missing.length}`);
  });
});

describe("terminal value guards", () => {
  it("refuses terminal growth at or above WACC", () => {
    for (const terminalGrowth of [0.1, 0.12]) {
      const outcome = runDcf(anchor(), assumptions({ wacc: 0.1, terminalGrowth }));
      assert.equal(outcome.ok, false, `wacc 10% vs g ${terminalGrowth * 100}% should not compute`);
      if (outcome.ok) throw new Error("unreachable");
      assert.ok(outcome.missing.some((m) => m.field === "waccSpread"));
    }
  });

  it("refuses a spread too small to be meaningful", () => {
    const outcome = runDcf(anchor(), assumptions({ wacc: 0.0501, terminalGrowth: 0.05 }));
    assert.equal(outcome.ok, false);
  });

  it("warns when the terminal value dominates", () => {
    // Low near-term cash flow with a high perpetuity pushes the terminal share up.
    const outcome = runDcf(
      anchor(),
      assumptions({
        years: Array.from({ length: 5 }, () => flatYear({ operatingMargin: 0.03 })),
        wacc: 0.08,
        terminalGrowth: 0.045,
      }),
    );
    const result = expectOk(outcome);
    if (result.terminalValueShare > 0.85) {
      assert.ok(result.warnings.some((w) => w.code === "terminal-heavy"));
    }
  });
});

describe("negative EBIT and cash flow", () => {
  it("charges no tax on losses and credits no benefit", () => {
    const result = expectOk(
      runDcf(anchor(), assumptions({ years: Array.from({ length: 5 }, () => flatYear({ operatingMargin: -0.1 })) })),
    );
    for (const year of result.forecast) {
      assert.equal(year.taxes, 0, "a loss must not generate a tax refund");
      assert.ok(year.ebit < 0);
      assert.equal(year.nopat, year.ebit, "NOPAT equals EBIT when no tax applies");
    }
    assert.ok(result.warnings.some((w) => w.code === "negative-ebit"));
  });

  it("flags a negative terminal-year cash flow rather than capitalizing it silently", () => {
    const result = expectOk(
      runDcf(anchor(), assumptions({ years: Array.from({ length: 5 }, () => flatYear({ operatingMargin: -0.2 })) })),
    );
    assert.ok(result.forecast.at(-1)!.ufcf < 0);
    assert.ok(result.warnings.some((w) => w.code === "negative-terminal-ufcf"));
  });

  it("flags negative equity value when net debt exceeds enterprise value", () => {
    const result = expectOk(
      runDcf(anchor({ netDebt: 50_000_000_000 }), assumptions()),
    );
    assert.ok(result.equityValue < 0);
    assert.ok(result.warnings.some((w) => w.code === "negative-equity"));
  });
});

describe("net cash companies", () => {
  it("puts equity value above enterprise value when net debt is negative", () => {
    const result = expectOk(runDcf(anchor({ netDebt: -400_000_000 }), assumptions()));
    closeTo(result.equityValue, result.enterpriseValue + 400_000_000);
    assert.ok(result.equityValue > result.enterpriseValue);
    assert.ok(result.warnings.some((w) => w.code === "net-cash"));
  });

  it("subtracts noncontrolling interests from equity value", () => {
    const withNci = expectOk(runDcf(anchor({ minorityInterest: 100_000_000 }), assumptions()));
    const without = expectOk(runDcf(anchor({ minorityInterest: 0 }), assumptions()));
    closeTo(withNci.equityValue, without.equityValue - 100_000_000);
  });
});

describe("sector applicability", () => {
  it("warns that an unlevered DCF is wrong for financials", () => {
    const result = expectOk(
      runDcf(anchor({ isFinancialSector: true, sicDescription: "State Commercial Banks" }), assumptions()),
    );
    assert.ok(result.warnings.some((w) => w.code === "financial-sector" && w.severity === "severe"));
  });
});

describe("missing price", () => {
  it("returns a valuation without upside when there is no market price", () => {
    const result = expectOk(runDcf(anchor({ currentPrice: null }), assumptions()));
    assert.ok(Number.isFinite(result.impliedSharePrice));
    assert.equal(result.upside, null);
    assert.ok(result.warnings.some((w) => w.code === "no-price"));
  });
});

/* ------------------------------------------------------- monotonic behavior */

describe("directional sanity", () => {
  it("lowers value as WACC rises", () => {
    const low = impliedPriceFor(anchor(), assumptions({ wacc: 0.08 }))!;
    const high = impliedPriceFor(anchor(), assumptions({ wacc: 0.12 }))!;
    assert.ok(high < low, `expected ${high} < ${low}`);
  });

  it("raises value as terminal growth rises", () => {
    const low = impliedPriceFor(anchor(), assumptions({ terminalGrowth: 0.01 }))!;
    const high = impliedPriceFor(anchor(), assumptions({ terminalGrowth: 0.03 }))!;
    assert.ok(high > low, `expected ${high} > ${low}`);
  });

  it("raises value as operating margin rises", () => {
    const low = impliedPriceFor(
      anchor(),
      assumptions({ years: Array.from({ length: 5 }, () => flatYear({ operatingMargin: 0.15 })) }),
    )!;
    const high = impliedPriceFor(
      anchor(),
      assumptions({ years: Array.from({ length: 5 }, () => flatYear({ operatingMargin: 0.25 })) }),
    )!;
    assert.ok(high > low);
  });
});

/* --------------------------------------------------------------- assumptions */

describe("derived defaults", () => {
  const history = (overrides: Partial<HistoricalYear>[] = []): HistoricalYear[] =>
    [2022, 2023, 2024].map((fiscalYear, i) => ({
      fiscalYear,
      periodEnd: `${fiscalYear}-12-31`,
      revenue: 1000 * (1 + i * 0.1),
      revenueGrowth: i === 0 ? null : 0.1,
      ebit: 200 * (1 + i * 0.1),
      operatingMargin: 0.2,
      taxRate: 0.22,
      da: 50,
      capex: 60,
      changeInNwc: 10,
      ufcf: 100,
      ...(overrides[i] ?? {}),
    }));

  it("uses medians of recent history", () => {
    const { assumptions: derived } = deriveDefaults(history());
    closeTo(derived.operatingMargin, 0.2);
    closeTo(derived.taxRate, 0.22);
  });

  it("falls back and reports when history cannot support a driver", () => {
    const blank = history([
      { operatingMargin: null, taxRate: null },
      { operatingMargin: null, taxRate: null },
      { operatingMargin: null, taxRate: null },
    ]);
    const { assumptions: derived, fallbacks } = deriveDefaults(blank);
    // The 21% federal statutory rate stands in for an unusable effective rate.
    closeTo(derived.taxRate, 0.21);
    assert.ok(fallbacks.includes("taxRate"));
    assert.ok(fallbacks.includes("operatingMargin"));
  });

  it("clamps implausible extrapolations", () => {
    const hypergrowth = history([
      { revenueGrowth: 2.5 },
      { revenueGrowth: 2.5 },
      { revenueGrowth: 2.5 },
    ]);
    const { assumptions: derived } = deriveDefaults(hypergrowth);
    assert.ok(derived.revenueGrowth <= 0.25, "250% growth must not be projected forward");
  });

  it("computes medians and clamps correctly", () => {
    assert.equal(median([1, 3, 2]), 2);
    assert.equal(median([1, 2, 3, 4]), 2.5);
    assert.equal(median([null, null]), null);
    assert.equal(clamp(5, 0, 1), 1);
    assert.equal(clamp(-5, 0, 1), 0);
    assert.equal(clamp(null, 0, 1), null);
  });
});

describe("scenarios", () => {
  const drivers = flatYear();

  it("keeps each scenario's assumptions independent", () => {
    const scenarios = buildScenarios(drivers);
    scenarios.base.assumptions.years[0].operatingMargin = 0.99;
    assert.notEqual(scenarios.bull.assumptions.years[0].operatingMargin, 0.99);
    assert.notEqual(scenarios.bear.assumptions.years[0].operatingMargin, 0.99);
  });

  it("orders bear below base below bull", () => {
    const scenarios = buildScenarios(drivers);
    const price = (id: "bear" | "base" | "bull") =>
      impliedPriceFor(anchor(), scenarios[id].assumptions)!;
    assert.ok(price("bear") < price("base"), "bear should value below base");
    assert.ok(price("bull") > price("base"), "bull should value above base");
  });

  it("fades growth toward the terminal rate", () => {
    const years = expandYears(flatYear({ revenueGrowth: 0.2 }), 0.02, 5);
    closeTo(years[0].revenueGrowth, 0.2);
    closeTo(years[4].revenueGrowth, 0.02);
    // Monotonically decreasing, so the final year meets the perpetuity smoothly.
    for (let i = 1; i < years.length; i++) {
      assert.ok(years[i].revenueGrowth <= years[i - 1].revenueGrowth);
    }
  });
});

describe("sensitivity grid", () => {
  it("prices every viable combination and blanks the rest", () => {
    const grid = buildSensitivityGrid(anchor(), assumptions());
    assert.ok(grid.rows.length > 0);
    assert.equal(grid.rows[0].length, grid.terminalGrowth.values.length);
    assert.ok(grid.centerPrice !== null);
  });

  it("decreases across rows as WACC rises", () => {
    const grid = buildSensitivityGrid(anchor(), assumptions());
    const column = grid.rows.map((row) => row[0]).filter((v): v is number => v !== null);
    for (let i = 1; i < column.length; i++) {
      assert.ok(column[i] < column[i - 1], "higher WACC must not raise value");
    }
  });

  it("returns null where terminal growth reaches WACC", () => {
    // A tight spread guarantees at least one invalid corner in the grid.
    const grid = buildSensitivityGrid(anchor(), assumptions({ wacc: 0.06, terminalGrowth: 0.045 }));
    const hasNull = grid.rows.some((row) => row.some((cell) => cell === null));
    assert.ok(hasNull, "expected at least one non-computable cell");
  });
});
