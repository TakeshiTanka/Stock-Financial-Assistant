/**
 * Valuation domain types.
 *
 * UNITS CONTRACT — every module under lib/valuation obeys this:
 *
 *   - Rates and percentages are **decimals**: 0.085 means 8.5%. Nothing in the
 *     engine ever receives or returns 8.5 to mean 8.5%. Conversion to display
 *     percentages happens only at the UI boundary.
 *   - Money is **absolute USD**, never millions or billions. SEC XBRL reports
 *     absolute dollars and the engine keeps that scale end to end so no factor
 *     of 1e6 can be dropped between layers.
 *   - Share counts are **absolute shares**, matching the same convention.
 *   - Signs follow the cash flow, not the caption: capex and ΔNWC are entered as
 *     positive numbers representing outflows and are subtracted by the engine.
 *     Net debt is negative when a company holds more cash than debt.
 */

import type { LineItemKey } from "@/lib/types";
import type { CompanyClassification } from "./classification";
import type { ProvenanceEntry } from "@/lib/provenance";
import type { ResolvedShares, ShareBasis } from "./shares";
import type { TerminalDiagnostic, TerminalMethod } from "./terminal";

/** Per-year forecast drivers. One of these per forecast year. */
export interface YearAssumptions {
  /** Revenue growth over the prior year. Decimal: 0.08 = 8%. */
  revenueGrowth: number;
  /** EBIT ÷ revenue. Decimal. May be negative for lossmaking forecasts. */
  operatingMargin: number;
  /** Cash tax rate applied to positive EBIT only. Decimal, 0–1. */
  taxRate: number;
  /** Depreciation & amortization ÷ revenue. Decimal. */
  daPctRevenue: number;
  /** Capital expenditure ÷ revenue, as a positive outflow. Decimal. */
  capexPctRevenue: number;
  /**
   * Change in net working capital per dollar of *incremental* revenue, as a
   * positive number meaning cash absorbed. Applied to the revenue delta rather
   * than to revenue itself, so shrinking revenue releases working capital.
   */
  nwcPctRevenueChange: number;
}

/** A complete, independently editable set of model assumptions. */
export interface DcfAssumptions {
  /** One entry per forecast year, ordered year 1 → year N. */
  years: YearAssumptions[];
  /** Weighted average cost of capital. Decimal. Must exceed terminalGrowth. */
  wacc: number;
  /**
   * Which WACC drives this scenario. `calculated` follows the CAPM build-up and
   * moves with it; `custom` pins the value in `wacc` regardless.
   */
  waccMode: "calculated" | "custom";
  /** Perpetual growth rate beyond the forecast horizon. Decimal. */
  terminalGrowth: number;
  /** Which terminal methodology to apply. */
  terminalMethod: TerminalMethod;
  /** EV/EBITDA multiple applied to terminal-year EBITDA when using exit multiple. */
  exitMultiple: number;
}

/**
 * The observed, non-negotiable facts a model is anchored to.
 *
 * Everything here comes from filings or market data rather than user judgement.
 * Nulls are preserved: the engine decides whether a missing value is fatal, and
 * no layer below substitutes a zero.
 */
export interface DcfAnchor {
  ticker: string;
  companyName: string;
  /** Revenue of the last reported fiscal year — the base the forecast grows from. */
  baseRevenue: number | null;
  /** Fiscal year label of that base period, e.g. 2025. */
  baseFiscalYear: number | null;
  /** Period end date of the base year, ISO. Used to disclose data staleness. */
  basePeriodEnd: string | null;
  /** Total debt less cash and short-term investments. Negative means net cash. */
  netDebt: number | null;
  /** Components kept for display so the bridge can be audited. */
  totalDebt: number | null;
  cashAndInvestments: number | null;
  /** Reporting date of the balance sheet the bridge was read from, ISO. */
  balanceSheetDate: string | null;
  /** Form that balance sheet came from, e.g. "10-Q". */
  balanceSheetForm: string | null;
  /** Date of the market price, ISO, so staleness against the balance sheet is visible. */
  priceDate: string | null;
  /** Book value of noncontrolling interests, subtracted from equity value. */
  minorityInterest: number | null;
  /**
   * Share count used for the per-share result. Weighted-average diluted from the
   * income statement — the measure EPS is struck on.
   */
  dilutedShares: number | null;
  /** Which share measure `dilutedShares` represents, for disclosure. */
  dilutedSharesBasis: ShareBasis | null;
  /** Full resolution record: measure chosen, why, and any caveat. */
  sharesResolution: ResolvedShares;
  /** Period-end shares outstanding, shown alongside for comparison. */
  currentSharesOutstanding: number | null;
  /** Latest market price per share, or null when price data is unavailable. */
  currentPrice: number | null;
  /** Company type and how far an unlevered DCF can be trusted for it. */
  classification: CompanyClassification;
  /** True when the classification is anything other than `appropriate`. */
  isFinancialSector: boolean;
  sicDescription: string | null;
}

/** An input the model cannot proceed without. */
export interface MissingInput {
  field: string;
  label: string;
  /** Why it is required, in analyst terms. */
  reason: string;
  /** The underlying line item, when the gap traces to a specific SEC concept. */
  lineItem?: LineItemKey;
}

export type WarningSeverity = "info" | "caution" | "severe";

/** A condition that does not block calculation but changes how to read it. */
export interface DcfWarning {
  code: string;
  severity: WarningSeverity;
  message: string;
}

/** One projected year, with every intermediate step retained for display. */
export interface ForecastYear {
  /** Fiscal year label, e.g. 2026. */
  fiscalYear: number;
  /** 1-based offset from the base year, used as the discount exponent. */
  periodIndex: number;
  revenue: number;
  revenueGrowth: number;
  ebit: number;
  operatingMargin: number;
  taxes: number;
  effectiveTaxRate: number;
  nopat: number;
  da: number;
  /** EBIT + D&A. Needed for the exit-multiple terminal method. */
  ebitda: number;
  capex: number;
  changeInNwc: number;
  ufcf: number;
  discountFactor: number;
  pvUfcf: number;
}

/** A historical year shown alongside the forecast for comparison. */
export interface HistoricalYear {
  fiscalYear: number;
  periodEnd: string;
  revenue: number | null;
  revenueGrowth: number | null;
  ebit: number | null;
  operatingMargin: number | null;
  taxRate: number | null;
  da: number | null;
  capex: number | null;
  changeInNwc: number | null;
  /** Unlevered free cash flow as actually reported, for sanity comparison. */
  ufcf: number | null;
}

export interface DcfResult {
  forecast: ForecastYear[];
  /** Sum of discounted forecast-period cash flows. */
  pvOfForecast: number;
  terminalValue: number;
  pvOfTerminalValue: number;
  /** Which method produced the terminal value, and its formula in words. */
  terminalMethod: TerminalMethod;
  terminalBasis: string;
  /** Share of enterprise value coming from the terminal value. 0–1. */
  terminalValueShare: number;
  /** Banded reading of that share. Heuristic, not a verdict on the valuation. */
  terminalDiagnostic: TerminalDiagnostic;
  /** Audit trail for the inputs behind this result. */
  provenance: ProvenanceEntry[];
  enterpriseValue: number;
  netDebt: number;
  minorityInterest: number;
  equityValue: number;
  dilutedShares: number;
  impliedSharePrice: number;
  currentPrice: number | null;
  /** Implied ÷ current − 1. Null when there is no current price. */
  upside: number | null;
  warnings: DcfWarning[];
}

/**
 * The engine's return type.
 *
 * A failed model has no `result` field at all, so a missing input cannot be
 * read as a number anywhere downstream — the absence is enforced by the type
 * system rather than by callers remembering to check.
 */
export type DcfOutcome =
  | { ok: true; result: DcfResult }
  | { ok: false; missing: MissingInput[]; warnings: DcfWarning[] };

export type ScenarioId = "bear" | "base" | "bull";

export interface Scenario {
  id: ScenarioId;
  label: string;
  description: string;
  assumptions: DcfAssumptions;
}
