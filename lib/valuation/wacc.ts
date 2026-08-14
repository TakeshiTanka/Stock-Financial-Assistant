/**
 * Weighted average cost of capital.
 *
 * Pure and typed, like the DCF engine it feeds. Every input carries a source
 * status, and any input that cannot be sourced is reported as missing rather
 * than replaced with a plausible-looking number — a WACC assembled from silent
 * defaults is indistinguishable from a real one on screen, and it drives the
 * single most consequential number in the model.
 *
 * Units follow the valuation contract: rates are decimals, money is absolute USD.
 */

import type { InputSource } from "@/lib/provenance";

export interface WaccInput<T = number> {
  value: T | null;
  source: InputSource;
  /** Where the figure came from, shown in the WACC build-up. */
  note: string;
}

export interface WaccInputs {
  riskFreeRate: WaccInput;
  equityRiskPremium: WaccInput;
  leveredBeta: WaccInput;
  /** Market value of equity. */
  equityValue: WaccInput;
  /** Book value of total debt, the standard practical proxy for market value. */
  debtValue: WaccInput;
  preTaxCostOfDebt: WaccInput;
  taxRate: WaccInput;
}

export interface WaccBuildUp {
  riskFreeRate: number;
  equityRiskPremium: number;
  leveredBeta: number;
  costOfEquity: number;
  preTaxCostOfDebt: number;
  afterTaxCostOfDebt: number;
  taxRate: number;
  equityValue: number;
  debtValue: number;
  equityWeight: number;
  debtWeight: number;
  calculatedWacc: number;
}

export interface WaccMissingInput {
  field: keyof WaccInputs;
  label: string;
  reason: string;
}

export type WaccOutcome =
  | { ok: true; build: WaccBuildUp; inputs: WaccInputs }
  | { ok: false; missing: WaccMissingInput[]; inputs: WaccInputs };

const LABELS: Record<keyof WaccInputs, string> = {
  riskFreeRate: "Risk-free rate",
  equityRiskPremium: "Equity risk premium",
  leveredBeta: "Levered beta",
  equityValue: "Market value of equity",
  debtValue: "Total debt",
  preTaxCostOfDebt: "Pre-tax cost of debt",
  taxRate: "Tax rate",
};

const REASONS: Record<keyof WaccInputs, string> = {
  riskFreeRate:
    "CAPM starts from a risk-free rate. No Treasury yield source is wired in, so this must be supplied.",
  equityRiskPremium:
    "The premium equities earn over the risk-free rate. There is no free source for a current market ERP, so this is a user judgement.",
  leveredBeta:
    "Beta scales the equity risk premium to this company. Computing it requires a regression against an index over matched return windows, which needs index price history the platform does not yet retrieve.",
  equityValue:
    "Market value of equity weights the cost of equity. It requires a share price and share count.",
  debtValue:
    "Total debt weights the cost of debt. It comes from the latest reported balance sheet.",
  preTaxCostOfDebt:
    "The company's borrowing rate. Interest expense divided by average debt is a usable proxy when both are reported.",
  taxRate:
    "The tax shield on debt depends on the marginal tax rate. The effective rate from filings is used as a proxy.",
};

function present(input: WaccInput): boolean {
  return input.value !== null && Number.isFinite(input.value);
}

/**
 * Compute WACC from CAPM plus a weighted cost of debt.
 *
 *   costOfEquity = riskFreeRate + leveredBeta × equityRiskPremium
 *   afterTaxCostOfDebt = preTaxCostOfDebt × (1 − taxRate)
 *   WACC = E/(D+E) × costOfEquity + D/(D+E) × afterTaxCostOfDebt
 *
 * A company with no debt is valid: the debt weight goes to zero and WACC reduces
 * to the cost of equity. Zero total capital is not valid and is reported as a
 * missing equity value rather than producing a division by zero.
 */
export function computeWacc(inputs: WaccInputs): WaccOutcome {
  const missing: WaccMissingInput[] = [];

  const required: Array<keyof WaccInputs> = [
    "riskFreeRate",
    "equityRiskPremium",
    "leveredBeta",
    "equityValue",
    "taxRate",
  ];

  for (const field of required) {
    if (!present(inputs[field])) {
      missing.push({ field, label: LABELS[field], reason: REASONS[field] });
    }
  }

  // Cost of debt only matters when there is debt to weight.
  const hasDebt = present(inputs.debtValue) && (inputs.debtValue.value ?? 0) > 0;
  if (hasDebt && !present(inputs.preTaxCostOfDebt)) {
    missing.push({
      field: "preTaxCostOfDebt",
      label: LABELS.preTaxCostOfDebt,
      reason: REASONS.preTaxCostOfDebt,
    });
  }
  if (!present(inputs.debtValue)) {
    missing.push({ field: "debtValue", label: LABELS.debtValue, reason: REASONS.debtValue });
  }

  if (missing.length) return { ok: false, missing, inputs };

  const riskFreeRate = inputs.riskFreeRate.value!;
  const equityRiskPremium = inputs.equityRiskPremium.value!;
  const leveredBeta = inputs.leveredBeta.value!;
  const equityValue = inputs.equityValue.value!;
  const debtValue = inputs.debtValue.value!;
  const taxRate = inputs.taxRate.value!;
  const preTaxCostOfDebt = hasDebt ? inputs.preTaxCostOfDebt.value! : 0;

  const totalCapital = equityValue + debtValue;
  if (!(totalCapital > 0)) {
    return {
      ok: false,
      inputs,
      missing: [
        {
          field: "equityValue",
          label: LABELS.equityValue,
          reason: "Total capital is zero or negative, so capital weights cannot be formed.",
        },
      ],
    };
  }

  const costOfEquity = riskFreeRate + leveredBeta * equityRiskPremium;
  const afterTaxCostOfDebt = preTaxCostOfDebt * (1 - taxRate);
  const equityWeight = equityValue / totalCapital;
  const debtWeight = debtValue / totalCapital;

  return {
    ok: true,
    inputs,
    build: {
      riskFreeRate,
      equityRiskPremium,
      leveredBeta,
      costOfEquity,
      preTaxCostOfDebt,
      afterTaxCostOfDebt,
      taxRate,
      equityValue,
      debtValue,
      equityWeight,
      debtWeight,
      calculatedWacc: equityWeight * costOfEquity + debtWeight * afterTaxCostOfDebt,
    },
  };
}

/**
 * Implied pre-tax cost of debt from reported figures.
 *
 * Interest expense over average total debt across the period. Returns null when
 * either side is missing or debt is negligible, since dividing a real interest
 * charge by a near-zero balance produces an absurd rate.
 */
export function impliedCostOfDebt(
  interestExpense: number | null,
  openingDebt: number | null,
  closingDebt: number | null,
): number | null {
  if (interestExpense === null || interestExpense <= 0) return null;

  const balances = [openingDebt, closingDebt].filter(
    (d): d is number => d !== null && Number.isFinite(d),
  );
  if (!balances.length) return null;

  const averageDebt = balances.reduce((a, b) => a + b, 0) / balances.length;
  if (averageDebt < 1_000_000) return null;

  const rate = interestExpense / averageDebt;
  // Outside this band the inputs are describing something other than a
  // borrowing rate — usually interest income netted into expense, or debt
  // raised late in the period.
  return rate > 0 && rate < 0.35 ? rate : null;
}
