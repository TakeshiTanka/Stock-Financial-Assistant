/**
 * Scenario construction.
 *
 * Bull and bear are seeded by shifting the base case, then held as fully
 * independent assumption sets. Editing one scenario never touches another —
 * they are separate objects from creation, not views over a shared base with
 * deltas applied at read time.
 */

import { DEFAULT_TERMINAL_GROWTH, DEFAULT_WACC, FORECAST_YEARS } from "./inputs";
import type { DcfAssumptions, Scenario, ScenarioId, YearAssumptions } from "./types";

/**
 * How each scenario departs from the derived base case.
 *
 * The shifts are deliberately modest. A bull case that doubles growth and halves
 * the discount rate produces a number that says more about the analyst than the
 * company; these move each driver by an amount a filing could plausibly support.
 */
interface ScenarioShift {
  revenueGrowth: number;
  operatingMargin: number;
  wacc: number;
  terminalGrowth: number;
  /** Points added to the default exit EV/EBITDA multiple. */
  exitMultiple: number;
  label: string;
  description: string;
}

const SHIFTS: Record<ScenarioId, ScenarioShift> = {
  bear: {
    revenueGrowth: -0.03,
    operatingMargin: -0.02,
    wacc: 0.01,
    terminalGrowth: -0.005,
    exitMultiple: -2,
    label: "Bear",
    description: "Growth and margins compress; capital costs more.",
  },
  base: {
    revenueGrowth: 0,
    operatingMargin: 0,
    wacc: 0,
    terminalGrowth: 0,
    exitMultiple: 0,
    label: "Base",
    description: "Three-year historical medians carried forward.",
  },
  bull: {
    revenueGrowth: 0.03,
    operatingMargin: 0.02,
    wacc: -0.01,
    terminalGrowth: 0.005,
    exitMultiple: 2,
    label: "Bull",
    description: "Growth and margins hold up; capital costs less.",
  },
};

/**
 * Fade growth toward the terminal rate across the forecast.
 *
 * A flat growth rate for five years followed by an abrupt drop to perpetuity
 * growth creates a discontinuity the terminal value then capitalizes. Linear
 * interpolation from the starting rate toward terminal growth is the standard
 * correction and keeps the final year consistent with the perpetuity it feeds.
 */
function fadeGrowth(startGrowth: number, terminalGrowth: number, years: number): number[] {
  if (years <= 1) return [startGrowth];
  return Array.from({ length: years }, (_, i) => {
    const progress = i / (years - 1);
    return startGrowth + (terminalGrowth - startGrowth) * progress;
  });
}

/** Expand a single set of drivers into per-year assumptions with faded growth. */
export function expandYears(
  base: YearAssumptions,
  terminalGrowth: number,
  years = FORECAST_YEARS,
): YearAssumptions[] {
  const growthPath = fadeGrowth(base.revenueGrowth, terminalGrowth, years);
  return growthPath.map((revenueGrowth) => ({ ...base, revenueGrowth }));
}

/** Build one scenario from the derived base drivers. */
export function buildScenario(
  id: ScenarioId,
  baseDrivers: YearAssumptions,
  years = FORECAST_YEARS,
  options: ScenarioOptions = {},
): Scenario {
  const shift = SHIFTS[id];
  const terminalGrowth = DEFAULT_TERMINAL_GROWTH + shift.terminalGrowth;

  const drivers: YearAssumptions = {
    ...baseDrivers,
    revenueGrowth: baseDrivers.revenueGrowth + shift.revenueGrowth,
    operatingMargin: baseDrivers.operatingMargin + shift.operatingMargin,
  };

  const assumptions: DcfAssumptions = {
    years: expandYears(drivers, terminalGrowth, years),
    wacc: (options.baseWacc ?? DEFAULT_WACC) + shift.wacc,
    waccMode: options.waccMode ?? "custom",
    terminalGrowth,
    terminalMethod: "perpetuityGrowth",
    // A market-average EV/EBITDA, shifted by scenario. Only used when the user
    // switches the terminal method; never applied silently.
    exitMultiple: 10 + shift.exitMultiple,
  };

  return { id, label: shift.label, description: shift.description, assumptions };
}

export interface ScenarioOptions {
  /** Base WACC before the per-scenario shift. Defaults to the placeholder rate. */
  baseWacc?: number;
  /** Whether that WACC came from the CAPM build-up or is a stand-in. */
  waccMode?: "calculated" | "custom";
}

export const SCENARIO_ORDER: ScenarioId[] = ["bear", "base", "bull"];

/** All three scenarios, each with its own independent assumption objects. */
export function buildScenarios(
  baseDrivers: YearAssumptions,
  years = FORECAST_YEARS,
  options: ScenarioOptions = {},
): Record<ScenarioId, Scenario> {
  return {
    bear: buildScenario("bear", baseDrivers, years, options),
    base: buildScenario("base", baseDrivers, years, options),
    bull: buildScenario("bull", baseDrivers, years, options),
  };
}
