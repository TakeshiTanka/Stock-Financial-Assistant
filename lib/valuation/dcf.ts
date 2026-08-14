/**
 * Unlevered discounted cash flow engine.
 *
 * Pure and synchronous: it takes an anchor and a set of assumptions and returns
 * either a complete model or the list of inputs that prevented one. It performs
 * no I/O, imports nothing from React, and holds no state, so the same call can
 * back a page render, a sensitivity grid, or a test.
 *
 * See `types.ts` for the units contract. In short: rates are decimals, money is
 * absolute USD, and outflows are entered positive and subtracted here.
 */

import type {
  DcfAnchor,
  DcfAssumptions,
  DcfOutcome,
  DcfResult,
  DcfWarning,
  ForecastYear,
  MissingInput,
} from "./types";

/**
 * Terminal value dominates most DCFs, but above this share the model is really
 * a statement about the perpetuity rather than about the forecast.
 */
const TERMINAL_SHARE_CAUTION = 0.85;

/** A WACC this close to terminal growth makes the perpetuity explode. */
const MIN_WACC_SPREAD = 0.005;

function requireFinite(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Collect every unusable input before returning, rather than failing on the
 * first. An analyst fixing a model wants the whole list at once.
 */
function collectMissing(anchor: DcfAnchor, assumptions: DcfAssumptions): MissingInput[] {
  const missing: MissingInput[] = [];

  if (!requireFinite(anchor.baseRevenue) || anchor.baseRevenue <= 0) {
    missing.push({
      field: "baseRevenue",
      label: "Base-year revenue",
      reason:
        "The forecast grows from the last reported fiscal year's revenue. Without it there is nothing to project.",
      lineItem: "revenue",
    });
  }

  if (!requireFinite(anchor.dilutedShares) || anchor.dilutedShares <= 0) {
    missing.push({
      field: "dilutedShares",
      label: "Diluted shares outstanding",
      reason:
        "Equity value is divided by diluted shares to reach a per-share value. Some filers, including several dual-class issuers, never tag a diluted count.",
      lineItem: "sharesDiluted",
    });
  }

  if (!requireFinite(anchor.netDebt)) {
    missing.push({
      field: "netDebt",
      label: "Net debt",
      reason:
        "Bridging enterprise value to equity value requires debt and cash from the latest balance sheet.",
      lineItem: "longTermDebt",
    });
  }

  if (!requireFinite(assumptions.wacc) || assumptions.wacc <= 0) {
    missing.push({
      field: "wacc",
      label: "Discount rate (WACC)",
      reason: "A positive discount rate is required to present-value future cash flows.",
    });
  }

  if (!requireFinite(assumptions.terminalGrowth)) {
    missing.push({
      field: "terminalGrowth",
      label: "Terminal growth rate",
      reason: "The perpetuity formula needs a terminal growth rate.",
    });
  }

  // The Gordon Growth denominator is (WACC − g). At or below zero the terminal
  // value is negative or infinite, which is not a valuation — it is a broken
  // assumption, and silently clamping it would hide that from the user.
  if (
    requireFinite(assumptions.wacc) &&
    requireFinite(assumptions.terminalGrowth) &&
    assumptions.wacc - assumptions.terminalGrowth < MIN_WACC_SPREAD
  ) {
    missing.push({
      field: "waccSpread",
      label: "WACC above terminal growth",
      reason:
        `The terminal value divides by (WACC − terminal growth), which must be positive. ` +
        `WACC is ${(assumptions.wacc * 100).toFixed(1)}% and terminal growth is ` +
        `${(assumptions.terminalGrowth * 100).toFixed(1)}%. Raise the discount rate or lower terminal growth.`,
    });
  }

  if (!assumptions.years.length) {
    missing.push({
      field: "years",
      label: "Forecast assumptions",
      reason: "At least one forecast year is required.",
    });
  }

  return missing;
}

/** Conditions worth flagging that do not prevent a calculation. */
function collectWarnings(
  anchor: DcfAnchor,
  result: Omit<DcfResult, "warnings">,
): DcfWarning[] {
  const warnings: DcfWarning[] = [];

  if (anchor.isFinancialSector) {
    warnings.push({
      code: "financial-sector",
      severity: "severe",
      message:
        `${anchor.sicDescription ?? "This company"} operates in a financial sector, where debt is raw ` +
        `material rather than financing. An unlevered DCF is the wrong tool here — a dividend discount ` +
        `or excess-returns model is the standard alternative.`,
    });
  }

  if (result.terminalValueShare > TERMINAL_SHARE_CAUTION) {
    warnings.push({
      code: "terminal-heavy",
      severity: "caution",
      message:
        `${(result.terminalValueShare * 100).toFixed(0)}% of enterprise value comes from the terminal ` +
        `value, so the result is driven mostly by the perpetuity assumption rather than the forecast.`,
    });
  }

  const finalUfcf = result.forecast.at(-1)?.ufcf;
  if (finalUfcf !== undefined && finalUfcf <= 0) {
    warnings.push({
      code: "negative-terminal-ufcf",
      severity: "severe",
      message:
        "Final-year unlevered free cash flow is negative, so the terminal value it capitalizes is also " +
        "negative. Growing a negative cash flow in perpetuity is not meaningful — extend the forecast " +
        "until cash flow turns positive.",
    });
  }

  if (result.forecast.some((y) => y.ebit < 0)) {
    warnings.push({
      code: "negative-ebit",
      severity: "caution",
      message:
        "One or more forecast years have negative EBIT. No tax benefit is credited on losses and no " +
        "loss carryforward is modeled, so taxes are held at zero in those years.",
    });
  }

  if (result.equityValue < 0) {
    warnings.push({
      code: "negative-equity",
      severity: "severe",
      message:
        "Enterprise value is less than net debt, implying negative equity value. The implied share " +
        "price below is not economically meaningful.",
    });
  }

  if (result.netDebt < 0) {
    warnings.push({
      code: "net-cash",
      severity: "info",
      message:
        `Net cash position of ${Math.abs(result.netDebt / 1e9).toFixed(2)}B — cash and short-term ` +
        `investments exceed total debt, so equity value is above enterprise value.`,
    });
  }

  if (anchor.currentPrice === null) {
    warnings.push({
      code: "no-price",
      severity: "info",
      message: "No current market price is available, so upside cannot be computed.",
    });
  }

  return warnings;
}

/**
 * Project one forecast year.
 *
 * Taxes are charged on positive EBIT only. A loss produces no cash tax and no
 * carryforward benefit, which understates value slightly for companies with
 * accumulated NOLs — the conservative direction, and stated in the UI.
 */
function projectYear(
  index: number,
  baseFiscalYear: number,
  priorRevenue: number,
  assumptions: DcfAssumptions,
): ForecastYear {
  const year = assumptions.years[index];
  const periodIndex = index + 1;

  const revenue = priorRevenue * (1 + year.revenueGrowth);
  const ebit = revenue * year.operatingMargin;
  const taxes = ebit > 0 ? ebit * year.taxRate : 0;
  const nopat = ebit - taxes;
  const da = revenue * year.daPctRevenue;
  const capex = revenue * year.capexPctRevenue;
  // Working capital scales with the *change* in revenue, so a contraction
  // releases cash rather than continuing to absorb it.
  const changeInNwc = (revenue - priorRevenue) * year.nwcPctRevenueChange;
  const ufcf = nopat + da - capex - changeInNwc;

  const discountFactor = 1 / Math.pow(1 + assumptions.wacc, periodIndex);

  return {
    fiscalYear: baseFiscalYear + periodIndex,
    periodIndex,
    revenue,
    revenueGrowth: year.revenueGrowth,
    ebit,
    operatingMargin: year.operatingMargin,
    taxes,
    effectiveTaxRate: ebit > 0 ? year.taxRate : 0,
    nopat,
    da,
    capex,
    changeInNwc,
    ufcf,
    discountFactor,
    pvUfcf: ufcf * discountFactor,
  };
}

/**
 * Run the model.
 *
 * Returns `{ ok: false, missing }` when a required input is absent rather than
 * defaulting it to zero — a DCF built on an implicit zero share count or zero
 * revenue produces a confident, wrong number, which is worse than no number.
 */
export function runDcf(anchor: DcfAnchor, assumptions: DcfAssumptions): DcfOutcome {
  const missing = collectMissing(anchor, assumptions);
  if (missing.length) {
    return {
      ok: false,
      missing,
      warnings: anchor.isFinancialSector
        ? [
            {
              code: "financial-sector",
              severity: "severe",
              message:
                `${anchor.sicDescription ?? "This company"} operates in a financial sector, where an ` +
                `unlevered DCF is the wrong tool. Missing operating income and capital expenditure ` +
                `tags are a symptom of that, not a data defect.`,
            },
          ]
        : [],
    };
  }

  // Every value below is proven present by collectMissing.
  const baseRevenue = anchor.baseRevenue!;
  const baseFiscalYear = anchor.baseFiscalYear ?? 0;
  const netDebt = anchor.netDebt!;
  const dilutedShares = anchor.dilutedShares!;
  const minorityInterest = anchor.minorityInterest ?? 0;

  const forecast: ForecastYear[] = [];
  let priorRevenue = baseRevenue;
  for (let i = 0; i < assumptions.years.length; i++) {
    const projected = projectYear(i, baseFiscalYear, priorRevenue, assumptions);
    forecast.push(projected);
    priorRevenue = projected.revenue;
  }

  const pvOfForecast = forecast.reduce((total, year) => total + year.pvUfcf, 0);

  const finalYear = forecast[forecast.length - 1];
  const terminalValue =
    (finalYear.ufcf * (1 + assumptions.terminalGrowth)) /
    (assumptions.wacc - assumptions.terminalGrowth);
  const pvOfTerminalValue = terminalValue * finalYear.discountFactor;

  const enterpriseValue = pvOfForecast + pvOfTerminalValue;
  // Guard the share calculation: an enterprise value of exactly zero would make
  // the share meaningless rather than 0.
  const terminalValueShare = enterpriseValue !== 0 ? pvOfTerminalValue / enterpriseValue : 0;

  // Minority interest is subtracted because consolidated cash flows include
  // subsidiaries the parent does not wholly own.
  const equityValue = enterpriseValue - netDebt - minorityInterest;
  const impliedSharePrice = equityValue / dilutedShares;

  const upside =
    anchor.currentPrice !== null && anchor.currentPrice > 0
      ? impliedSharePrice / anchor.currentPrice - 1
      : null;

  const partial: Omit<DcfResult, "warnings"> = {
    forecast,
    pvOfForecast,
    terminalValue,
    pvOfTerminalValue,
    terminalValueShare,
    enterpriseValue,
    netDebt,
    minorityInterest,
    equityValue,
    dilutedShares,
    impliedSharePrice,
    currentPrice: anchor.currentPrice,
    upside,
  };

  return { ok: true, result: { ...partial, warnings: collectWarnings(anchor, partial) } };
}

/**
 * Implied share price only, or null when the model cannot be built.
 * Used by the sensitivity grid, where a failed cell should render blank rather
 * than propagate an exception.
 */
export function impliedPriceFor(
  anchor: DcfAnchor,
  assumptions: DcfAssumptions,
): number | null {
  const outcome = runDcf(anchor, assumptions);
  if (!outcome.ok) return null;
  const price = outcome.result.impliedSharePrice;
  return Number.isFinite(price) ? price : null;
}
