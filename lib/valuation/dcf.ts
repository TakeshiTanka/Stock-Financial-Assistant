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

import { applicabilityLabel } from "./classification";
import { fromValue, type ProvenanceEntry } from "@/lib/provenance";
import { MIN_WACC_SPREAD, computeTerminalValue, diagnoseTerminalReliance } from "./terminal";
import type {
  DcfAnchor,
  DcfAssumptions,
  DcfOutcome,
  DcfResult,
  DcfWarning,
  ForecastYear,
  MissingInput,
} from "./types";

const usd = (n: number | null) =>
  n === null ? "—" : `$${(n / 1e9).toFixed(2)}B`;
const pct = (n: number | null) => (n === null ? "—" : `${(n * 100).toFixed(2)}%`);

/** Audit trail for the figures this model was built on. */
function buildProvenance(anchor: DcfAnchor, assumptions: DcfAssumptions): ProvenanceEntry[] {
  const period = anchor.baseFiscalYear ? `FY${anchor.baseFiscalYear}` : undefined;
  return [
    fromValue("Base revenue", anchor.baseRevenue, "reported", {
      formatted: usd(anchor.baseRevenue),
      period,
      asOf: anchor.basePeriodEnd ?? undefined,
    }),
    fromValue("Total debt", anchor.totalDebt, "reported", {
      formatted: usd(anchor.totalDebt),
      asOf: anchor.balanceSheetDate ?? undefined,
      period: anchor.balanceSheetForm ?? undefined,
    }),
    fromValue("Cash & investments", anchor.cashAndInvestments, "reported", {
      formatted: usd(anchor.cashAndInvestments),
      asOf: anchor.balanceSheetDate ?? undefined,
      period: anchor.balanceSheetForm ?? undefined,
    }),
    fromValue("Net debt", anchor.netDebt, "calculated", {
      formatted: usd(anchor.netDebt),
      derivation: "Total debt − cash and short-term investments",
      asOf: anchor.balanceSheetDate ?? undefined,
    }),
    fromValue("Noncontrolling interests", anchor.minorityInterest, "reported", {
      formatted: usd(anchor.minorityInterest),
      asOf: anchor.balanceSheetDate ?? undefined,
    }),
    fromValue("Diluted shares", anchor.dilutedShares, "reported", {
      formatted: anchor.dilutedShares === null ? "—" : `${(anchor.dilutedShares / 1e9).toFixed(3)}B`,
      unit: "shares",
      derivation: "Weighted-average diluted shares from the income statement",
      period,
    }),
    fromValue("Stock price", anchor.currentPrice, "marketData", {
      formatted: anchor.currentPrice === null ? "—" : `$${anchor.currentPrice.toFixed(2)}`,
      unit: "perShare",
      asOf: anchor.priceDate ?? undefined,
    }),
    fromValue("WACC", assumptions.wacc, assumptions.waccMode === "custom" ? "userEntered" : "calculated", {
      formatted: pct(assumptions.wacc),
      unit: "percent",
      derivation:
        assumptions.waccMode === "custom"
          ? "Entered directly"
          : "CAPM cost of equity and after-tax cost of debt, weighted by capital structure",
    }),
    assumptions.terminalMethod === "perpetuityGrowth"
      ? fromValue("Terminal growth", assumptions.terminalGrowth, "userEntered", {
          formatted: pct(assumptions.terminalGrowth),
          unit: "percent",
        })
      : fromValue("Exit multiple", assumptions.exitMultiple, "userEntered", {
          formatted: `${assumptions.exitMultiple.toFixed(1)}×`,
          unit: "ratio",
        }),
  ];
}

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
      label: "Revenue unavailable",
      reason:
        "The platform could not reliably identify a complete annual revenue fact for the forecast base year. The forecast grows from the last reported fiscal year, so without it there is nothing to project.",
      lineItem: "revenue",
    });
  }

  if (!requireFinite(anchor.dilutedShares) || anchor.dilutedShares <= 0) {
    missing.push({
      field: "dilutedShares",
      label: "Shares unavailable",
      reason:
        "The platform could not determine a sufficiently reliable share count for per-share valuation. It checked the cover-page count, period-end shares outstanding, and both weighted-average denominators. Enterprise and equity value are still shown below.",
      lineItem: "sharesDiluted",
    });
  }

  if (!requireFinite(anchor.netDebt)) {
    missing.push({
      field: "netDebt",
      label: "Net debt",
      reason:
        "Net debt unavailable: bridging enterprise value to equity value requires debt and cash from the latest reported balance sheet, and neither could be resolved.",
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
  // assumption, and silently clamping it would hide that from the user. Only
  // applies to the perpetuity method; an exit multiple has no such constraint.
  if (
    assumptions.terminalMethod === "perpetuityGrowth" &&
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

  if (
    assumptions.terminalMethod === "exitMultiple" &&
    (!requireFinite(assumptions.exitMultiple) || assumptions.exitMultiple <= 0)
  ) {
    missing.push({
      field: "exitMultiple",
      label: "Exit EV/EBITDA multiple",
      reason: "The exit-multiple method needs a positive EV/EBITDA multiple to apply to terminal-year EBITDA.",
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

  const { classification } = anchor;
  if (classification.dcfApplicability !== "appropriate") {
    warnings.push({
      code: "company-type",
      severity: classification.dcfApplicability === "generallyInappropriate" ? "severe" : "caution",
      message:
        `${classification.label} — standard DCF applicability: ${applicabilityLabel(classification.dcfApplicability)}. ` +
        `${classification.rationale}` +
        (classification.preferredMethods.length
          ? ` More common approaches: ${classification.preferredMethods.join(", ")}.`
          : ""),
    });
  }

  if (result.terminalDiagnostic.band !== "normal") {
    warnings.push({
      code: "terminal-reliance",
      severity: result.terminalDiagnostic.band === "high" ? "caution" : "info",
      message: `Terminal value is ${(result.terminalValueShare * 100).toFixed(0)}% of enterprise value. ${result.terminalDiagnostic.message}`,
    });
  }

  const finalUfcf = result.forecast.at(-1)?.ufcf;
  if (result.terminalMethod === "perpetuityGrowth" && finalUfcf !== undefined && finalUfcf <= 0) {
    warnings.push({
      code: "negative-terminal-ufcf",
      severity: "severe",
      message:
        "Final-year unlevered free cash flow is negative, so the terminal value it capitalizes is also " +
        "negative. Growing a negative cash flow in perpetuity is not meaningful — extend the forecast " +
        "until cash flow turns positive, or switch to an exit multiple.",
    });
  }

  if (result.terminalMethod === "exitMultiple" && (result.forecast.at(-1)?.ebitda ?? 0) <= 0) {
    warnings.push({
      code: "negative-terminal-ebitda",
      severity: "severe",
      message:
        "Terminal-year EBITDA is negative, so applying a positive exit multiple produces a negative " +
        "terminal value. The multiple has no meaning against a negative base.",
    });
  }

  if (result.forecast.some((y) => y.ebit < 0)) {
    warnings.push({
      code: "negative-ebit",
      severity: "caution",
      message:
        "One or more forecast years have negative EBIT. Taxes are held at zero in those years: losses " +
        "generate no cash tax, and net operating loss carryforwards are not currently modeled, so a " +
        "company with accumulated NOLs will show more tax than it is likely to pay.",
    });
  }

  // The bridge is priced against today's market but built from the last filed
  // balance sheet. Beyond roughly a quarter the gap is worth stating outright.
  if (anchor.balanceSheetDate && anchor.priceDate) {
    const days = Math.round(
      (Date.parse(`${anchor.priceDate}T00:00:00Z`) - Date.parse(`${anchor.balanceSheetDate}T00:00:00Z`)) /
        86_400_000,
    );
    if (days > 100) {
      warnings.push({
        code: "stale-balance-sheet",
        severity: "info",
        message:
          `Net debt reflects the ${anchor.balanceSheetForm ?? "latest"} balance sheet dated ` +
          `${anchor.balanceSheetDate}, ${days} days before the price date. Cash and debt balances may have moved since.`,
      });
    }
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
  // EBITDA is EBIT before the non-cash depreciation charge, used by the
  // exit-multiple terminal method.
  const ebitda = ebit + da;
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
    ebitda,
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
      warnings:
        anchor.classification.dcfApplicability !== "appropriate"
          ? [
              {
                code: "company-type",
                severity:
                  anchor.classification.dcfApplicability === "generallyInappropriate"
                    ? "severe"
                    : "caution",
                message:
                  `${anchor.classification.label} — ${anchor.classification.rationale} ` +
                  `Missing operating income and capital expenditure tags are a symptom of that, not a data defect.`,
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

  const terminal = computeTerminalValue(
    assumptions.terminalMethod === "exitMultiple"
      ? {
          method: "exitMultiple",
          finalEbitda: finalYear.ebitda,
          exitMultiple: assumptions.exitMultiple,
        }
      : {
          method: "perpetuityGrowth",
          finalUfcf: finalYear.ufcf,
          wacc: assumptions.wacc,
          terminalGrowth: assumptions.terminalGrowth,
        },
  );

  if (!terminal.ok) {
    return {
      ok: false,
      warnings: [],
      missing: [
        {
          field: "terminalValue",
          label: "Terminal value",
          reason: terminal.failure.message,
        },
      ],
    };
  }

  const terminalValue = terminal.terminalValue;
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
    terminalMethod: assumptions.terminalMethod,
    terminalBasis: terminal.basis,
    terminalValueShare,
    terminalDiagnostic: diagnoseTerminalReliance(terminalValueShare),
    provenance: buildProvenance(anchor, assumptions),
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
