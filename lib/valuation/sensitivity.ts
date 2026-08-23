/**
 * DCF sensitivity evaluation.
 *
 * Every cell reruns the canonical DCF engine with temporary assumptions. This
 * module owns grid construction and result classification; React only selects
 * settings and renders the resulting matrix.
 */

import { runDcf } from "./dcf";
import { MIN_WACC_SPREAD, type TerminalMethod } from "./terminal";
import type { DcfAnchor, DcfAssumptions, DcfResult, ScenarioId } from "./types";

export type SensitivityGridSize = 5 | 7;
export type SensitivityCellState = "valid" | "invalid" | "missing" | "notMeaningful" | "notApplicable";

export interface SensitivityAxis {
  values: number[];
  centerIndex: number;
}

export interface SensitivityCellDetail {
  enterpriseValue: number;
  equityValue: number;
  impliedSharePrice: number;
  upside: number | null;
  terminalValue: number;
  pvOfTerminalValue: number;
  terminalValueShare: number;
  pvOfForecast: number;
  netDebt: number;
  minorityInterest: number;
  dilutedShares: number;
  terminalBasis: string;
}

export interface SensitivityCell {
  rowIndex: number;
  columnIndex: number;
  wacc: number;
  terminalAssumption: number;
  state: SensitivityCellState;
  reason: string | null;
  detail: SensitivityCellDetail | null;
  isCenter: boolean;
}

export interface SensitivityRange {
  low: number;
  median: number;
  high: number;
  validCells: number;
}

export interface SensitivityMatrix {
  available: true;
  scenarioId: ScenarioId;
  terminalMethod: TerminalMethod;
  size: SensitivityGridSize;
  wacc: SensitivityAxis;
  terminal: SensitivityAxis;
  rows: SensitivityCell[][];
  center: SensitivityCell;
  range: SensitivityRange | null;
  methodology: string;
}

export interface UnavailableSensitivityMatrix {
  available: false;
  scenarioId: ScenarioId;
  terminalMethod: TerminalMethod;
  reason: string;
  state: Extract<SensitivityCellState, "missing" | "notMeaningful" | "notApplicable">;
}

export type DcfSensitivityMatrix = SensitivityMatrix | UnavailableSensitivityMatrix;

export interface SensitivityOptions {
  scenarioId?: ScenarioId;
  size?: SensitivityGridSize;
  waccStep?: number;
  growthStep?: number;
  exitMultipleStep?: number;
}

function axis(center: number, step: number, size: SensitivityGridSize): SensitivityAxis {
  const centerIndex = Math.floor(size / 2);
  return {
    centerIndex,
    values: Array.from({ length: size }, (_, index) => index === centerIndex
      ? center
      : Number((center + (index - centerIndex) * step).toFixed(6))),
  };
}

function compactResult(result: DcfResult): SensitivityCellDetail {
  return {
    enterpriseValue: result.enterpriseValue,
    equityValue: result.equityValue,
    impliedSharePrice: result.impliedSharePrice,
    upside: result.upside,
    terminalValue: result.terminalValue,
    pvOfTerminalValue: result.pvOfTerminalValue,
    terminalValueShare: result.terminalValueShare,
    pvOfForecast: result.pvOfForecast,
    netDebt: result.netDebt,
    minorityInterest: result.minorityInterest,
    dilutedShares: result.dilutedShares,
    terminalBasis: result.terminalBasis,
  };
}

function temporaryAssumptions(
  source: DcfAssumptions,
  method: TerminalMethod,
  wacc: number,
  terminalAssumption: number,
): DcfAssumptions {
  return {
    ...source,
    years: source.years.map((year) => ({ ...year })),
    wacc,
    terminalMethod: method,
    terminalGrowth: method === "perpetuityGrowth" ? terminalAssumption : source.terminalGrowth,
    exitMultiple: method === "exitMultiple" ? terminalAssumption : source.exitMultiple,
  };
}

function evaluateCell(
  anchor: DcfAnchor,
  assumptions: DcfAssumptions,
  method: TerminalMethod,
  wacc: number,
  terminalAssumption: number,
  rowIndex: number,
  columnIndex: number,
  centerIndex: number,
): SensitivityCell {
  const common = {
    rowIndex,
    columnIndex,
    wacc,
    terminalAssumption,
    isCenter: rowIndex === centerIndex && columnIndex === centerIndex,
  };

  if (method === "perpetuityGrowth" && wacc - terminalAssumption < MIN_WACC_SPREAD) {
    return {
      ...common,
      state: "invalid",
      reason: `WACC must exceed terminal growth by at least ${(MIN_WACC_SPREAD * 100).toFixed(2)} percentage points.`,
      detail: null,
    };
  }

  if (method === "exitMultiple" && terminalAssumption <= 0) {
    return {
      ...common,
      state: "invalid",
      reason: "Exit EV/EBITDA must be positive.",
      detail: null,
    };
  }

  const outcome = runDcf(
    anchor,
    temporaryAssumptions(assumptions, method, wacc, terminalAssumption),
  );
  if (!outcome.ok) {
    return {
      ...common,
      state: "missing",
      reason: outcome.missing.map(({ label }) => label).join(", "),
      detail: null,
    };
  }

  const finalYear = outcome.result.forecast.at(-1);
  if (method === "exitMultiple" && (!finalYear || finalYear.ebitda <= 0)) {
    return {
      ...common,
      state: "notMeaningful",
      reason: "Terminal-year EBITDA is non-positive, so an exit multiple is not meaningful.",
      detail: null,
    };
  }

  const detail = compactResult(outcome.result);
  if (!Object.values(detail).every((value) => value === null || typeof value === "string" || Number.isFinite(value))) {
    return { ...common, state: "missing", reason: "The DCF produced a non-finite result.", detail: null };
  }

  return { ...common, state: "valid", reason: null, detail };
}

function rangeFor(rows: SensitivityCell[][]): SensitivityRange | null {
  const prices = rows
    .flat()
    .filter((cell): cell is SensitivityCell & { detail: SensitivityCellDetail } =>
      cell.state === "valid" && cell.detail !== null,
    )
    .map(({ detail }) => detail.impliedSharePrice)
    .sort((a, b) => a - b);
  if (!prices.length) return null;
  const middle = Math.floor(prices.length / 2);
  return {
    low: prices[0],
    median: prices.length % 2 ? prices[middle] : (prices[middle - 1] + prices[middle]) / 2,
    high: prices.at(-1)!,
    validCells: prices.length,
  };
}

/** Build a deterministic matrix around one scenario without mutating it. */
export function buildDcfSensitivityMatrix(
  anchor: DcfAnchor,
  assumptions: DcfAssumptions,
  options: SensitivityOptions = {},
): DcfSensitivityMatrix {
  const scenarioId = options.scenarioId ?? "base";
  const terminalMethod = assumptions.terminalMethod;

  if (anchor.classification.dcfApplicability !== "appropriate") {
    return {
      available: false,
      scenarioId,
      terminalMethod,
      state: "notApplicable",
      reason: `Standard DCF sensitivity is ${anchor.classification.dcfApplicability === "caution" ? "withheld as a use-with-caution method" : "generally inappropriate"} for ${anchor.classification.label.toLowerCase()} issuers.`,
    };
  }

  const centerOutcome = runDcf(anchor, assumptions);
  if (!centerOutcome.ok) {
    return {
      available: false,
      scenarioId,
      terminalMethod,
      state: "missing",
      reason: `Sensitivity unavailable: ${centerOutcome.missing.map(({ label }) => label.toLowerCase()).join(", ")}.`,
    };
  }

  if (
    terminalMethod === "exitMultiple" &&
    (centerOutcome.result.forecast.at(-1)?.ebitda ?? Number.NEGATIVE_INFINITY) <= 0
  ) {
    return {
      available: false,
      scenarioId,
      terminalMethod,
      state: "notMeaningful",
      reason: "Sensitivity unavailable: terminal-year EBITDA is non-positive, so an exit multiple is not meaningful.",
    };
  }

  const size = options.size ?? 5;
  const wacc = axis(assumptions.wacc, options.waccStep ?? 0.005, size);
  const terminalCenter = terminalMethod === "perpetuityGrowth"
    ? assumptions.terminalGrowth
    : assumptions.exitMultiple;
  const terminal = axis(
    terminalCenter,
    terminalMethod === "perpetuityGrowth"
      ? options.growthStep ?? 0.005
      : options.exitMultipleStep ?? 1,
    size,
  );
  const rows = wacc.values.map((waccValue, rowIndex) =>
    terminal.values.map((terminalValue, columnIndex) =>
      evaluateCell(
        anchor,
        assumptions,
        terminalMethod,
        waccValue,
        terminalValue,
        rowIndex,
        columnIndex,
        wacc.centerIndex,
      ),
    ),
  );
  const center = rows[wacc.centerIndex][terminal.centerIndex];

  return {
    available: true,
    scenarioId,
    terminalMethod,
    size,
    wacc,
    terminal,
    rows,
    center,
    range: rangeFor(rows),
    methodology: terminalMethod === "perpetuityGrowth"
      ? "Each cell reruns the canonical unlevered DCF with the selected scenario's operating forecast, varying only WACC and terminal growth."
      : "Each cell reruns the canonical unlevered DCF with the selected scenario's operating forecast and terminal EBITDA, varying only WACC and exit EV/EBITDA.",
  };
}

/** Backward-compatible name retained for existing callers. */
export const buildSensitivityGrid = buildDcfSensitivityMatrix;
