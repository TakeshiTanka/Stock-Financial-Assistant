/**
 * Terminal value methodologies.
 *
 * Isolated from the DCF engine so each method is independently testable and a
 * third (liquidation value, fade-to-ROIC) can be added without touching the
 * cash flow projection.
 */

export type TerminalMethod = "perpetuityGrowth" | "exitMultiple";

/** The spread below which the Gordon Growth denominator stops being meaningful. */
export const MIN_WACC_SPREAD = 0.005;

export interface PerpetuityInput {
  method: "perpetuityGrowth";
  /** Final forecast year unlevered free cash flow. */
  finalUfcf: number;
  wacc: number;
  terminalGrowth: number;
}

export interface ExitMultipleInput {
  method: "exitMultiple";
  /** Final forecast year EBITDA. */
  finalEbitda: number;
  /** EV / EBITDA multiple applied at the end of the forecast. */
  exitMultiple: number;
}

export type TerminalInput = PerpetuityInput | ExitMultipleInput;

export interface TerminalFailure {
  code: "wacc-not-above-growth" | "missing-ebitda" | "invalid-multiple";
  message: string;
}

export type TerminalOutcome =
  | { ok: true; terminalValue: number; basis: string }
  | { ok: false; failure: TerminalFailure };

/**
 * Terminal value.
 *
 * Perpetuity growth capitalizes the year after the forecast:
 *   TV = UFCF(n) × (1 + g) / (WACC − g)
 * The denominator must be positive by a meaningful margin. At or below zero the
 * result is negative or unbounded, which is a broken assumption rather than a
 * large valuation, so it is refused instead of clamped.
 *
 * Exit multiple applies a market multiple to terminal-year EBITDA:
 *   TV = EBITDA(n) × exit multiple
 * This carries its own circularity — today's multiples embed today's growth and
 * rate expectations — but it anchors to observable prices rather than to a
 * perpetual growth assumption, which is why analysts commonly show both.
 */
export function computeTerminalValue(input: TerminalInput): TerminalOutcome {
  if (input.method === "perpetuityGrowth") {
    const { finalUfcf, wacc, terminalGrowth } = input;

    if (!Number.isFinite(wacc) || !Number.isFinite(terminalGrowth)) {
      return {
        ok: false,
        failure: { code: "wacc-not-above-growth", message: "WACC and terminal growth must both be numbers." },
      };
    }

    if (wacc - terminalGrowth < MIN_WACC_SPREAD) {
      return {
        ok: false,
        failure: {
          code: "wacc-not-above-growth",
          message:
            `Terminal value divides by (WACC − terminal growth), which must be positive. WACC is ` +
            `${(wacc * 100).toFixed(2)}% and terminal growth is ${(terminalGrowth * 100).toFixed(2)}%. ` +
            `Raise the discount rate or lower terminal growth.`,
        },
      };
    }

    return {
      ok: true,
      terminalValue: (finalUfcf * (1 + terminalGrowth)) / (wacc - terminalGrowth),
      basis: `UFCF × (1 + ${(terminalGrowth * 100).toFixed(2)}%) ÷ (${(wacc * 100).toFixed(2)}% − ${(terminalGrowth * 100).toFixed(2)}%)`,
    };
  }

  const { finalEbitda, exitMultiple } = input;

  if (!Number.isFinite(exitMultiple) || exitMultiple <= 0) {
    return {
      ok: false,
      failure: { code: "invalid-multiple", message: "Exit multiple must be greater than zero." },
    };
  }

  if (!Number.isFinite(finalEbitda)) {
    return {
      ok: false,
      failure: {
        code: "missing-ebitda",
        message: "Terminal-year EBITDA is unavailable, so an exit multiple cannot be applied.",
      },
    };
  }

  return {
    ok: true,
    terminalValue: finalEbitda * exitMultiple,
    basis: `Terminal EBITDA × ${exitMultiple.toFixed(1)}×`,
  };
}

export type TerminalReliance = "normal" | "elevated" | "high";

export interface TerminalDiagnostic {
  share: number;
  band: TerminalReliance;
  message: string;
}

/**
 * Characterize how much of enterprise value rests on the terminal value.
 *
 * These bands are conventions, not rules. A mature, slow-growing business can
 * legitimately sit above 80% because most of its value genuinely lies beyond a
 * five-year window. The point is to tell the reader where the value is coming
 * from, not to score the valuation.
 */
export function diagnoseTerminalReliance(share: number): TerminalDiagnostic {
  if (share < 0.65) {
    return {
      share,
      band: "normal",
      message: "Most of the value is supported by the explicit forecast period.",
    };
  }
  if (share < 0.8) {
    return {
      share,
      band: "elevated",
      message:
        "A majority of value comes from the terminal period. This is common for a five-year forecast and is not by itself a problem.",
    };
  }
  return {
    share,
    band: "high",
    message:
      "Value is dominated by the terminal assumption, so the result is closer to a statement about the perpetuity than about the forecast. Consider a longer forecast horizon or cross-checking with an exit multiple.",
  };
}
