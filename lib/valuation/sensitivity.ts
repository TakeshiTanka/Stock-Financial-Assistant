/**
 * WACC × terminal-growth sensitivity grid.
 *
 * Reruns the same engine per cell rather than approximating around the base
 * case, so every cell is a real model with the same guards — a combination where
 * WACC no longer exceeds terminal growth returns null and renders blank instead
 * of a spuriously large number.
 */

import { impliedPriceFor } from "./dcf";
import type { DcfAnchor, DcfAssumptions } from "./types";

export interface SensitivityAxis {
  /** Values in decimal form, ascending. */
  values: number[];
  /** Index of the value matching the current assumption, or -1. */
  currentIndex: number;
}

export interface SensitivityGrid {
  wacc: SensitivityAxis;
  terminalGrowth: SensitivityAxis;
  /** rows[waccIndex][growthIndex] — null where the model cannot be built. */
  rows: Array<Array<number | null>>;
  /** Implied price at the current assumptions, for relative shading. */
  centerPrice: number | null;
}

/** Symmetric steps around a center value, clamped so nothing goes non-positive. */
function axis(center: number, step: number, steps: number, floor = 0.0005): number[] {
  const values: number[] = [];
  for (let i = -steps; i <= steps; i++) {
    values.push(Math.max(center + i * step, floor));
  }
  // A clamped-to-floor duplicate would render two identical columns.
  return Array.from(new Set(values.map((v) => Number(v.toFixed(6))))).sort((a, b) => a - b);
}

export function buildSensitivityGrid(
  anchor: DcfAnchor,
  assumptions: DcfAssumptions,
  {
    waccStep = 0.005,
    growthStep = 0.005,
    steps = 3,
  }: { waccStep?: number; growthStep?: number; steps?: number } = {},
): SensitivityGrid {
  const waccValues = axis(assumptions.wacc, waccStep, steps);
  const growthValues = axis(assumptions.terminalGrowth, growthStep, steps);

  const rows = waccValues.map((wacc) =>
    growthValues.map((terminalGrowth) =>
      impliedPriceFor(anchor, { ...assumptions, wacc, terminalGrowth }),
    ),
  );

  const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

  return {
    wacc: {
      values: waccValues,
      currentIndex: waccValues.findIndex((v) => near(v, assumptions.wacc)),
    },
    terminalGrowth: {
      values: growthValues,
      currentIndex: growthValues.findIndex((v) => near(v, assumptions.terminalGrowth)),
    },
    rows,
    centerPrice: impliedPriceFor(anchor, assumptions),
  };
}
