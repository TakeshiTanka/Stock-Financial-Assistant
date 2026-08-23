/**
 * Bridges normalized SEC facts to valuation inputs.
 *
 * This is the only module that knows about `Financials`; the engine itself sees
 * plain numbers. Nothing here invents data — every field stays null when the
 * underlying filing does not support it, and the engine decides what is fatal.
 */

import type { CompanyData } from "@/lib/company-data";
import { filerReportsDebt, resolveNetDebt } from "@/lib/metrics";
import type { Financials, LineItemKey } from "@/lib/types";
import { classifyCompany } from "./classification";
import { resolveValuationShares } from "./shares";
import { impliedCostOfDebt, type WaccInputs } from "./wacc";
import type { DcfAnchor, HistoricalYear, YearAssumptions } from "./types";

/** Number of forecast years the model projects. */
export const FORECAST_YEARS = 5;

/** How many historical years feed the default assumptions. */
const LOOKBACK_YEARS = 3;

function factValue(fin: Financials, key: LineItemKey, period: string): number | null {
  return fin.facts[key]?.[period]?.value ?? null;
}

/** Median of the present values, or null when nothing is available. */
export function median(values: Array<number | null>): number | null {
  const present = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (!present.length) return null;
  const sorted = [...present].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Constrain a derived default to a defensible range. Null passes through. */
export function clamp(value: number | null, min: number, max: number): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return Math.min(Math.max(value, min), max);
}

/**
 * Net working capital, excluding cash and debt.
 *
 * Operating working capital only: cash is part of the net debt bridge and
 * short-term borrowings are financing, so including either would double-count.
 * Returns null unless at least one component is present, so a company that
 * reports no working capital detail produces no fabricated zero.
 */
function netWorkingCapital(fin: Financials, period: string): number | null {
  const receivables = factValue(fin, "receivables", period);
  const inventory = factValue(fin, "inventory", period);
  const payables = factValue(fin, "accountsPayable", period);
  if (receivables === null && inventory === null && payables === null) return null;
  return (receivables ?? 0) + (inventory ?? 0) - (payables ?? 0);
}

/** Historical actuals, oldest first, for display beside the forecast. */
export function buildHistory(fin: Financials, years = 5): HistoricalYear[] {
  const periods = fin.annual.slice(-years);

  return periods.map((period, index) => {
    const previous = index > 0 ? periods[index - 1] : null;
    const revenue = factValue(fin, "revenue", period.key);
    const priorRevenue = previous ? factValue(fin, "revenue", previous.key) : null;
    const ebit = factValue(fin, "operatingIncome", period.key);
    const pretax = factValue(fin, "pretaxIncome", period.key);
    const tax = factValue(fin, "incomeTaxExpense", period.key);
    const da = factValue(fin, "depreciationAmortization", period.key);
    const capex = factValue(fin, "capex", period.key);

    const nwc = netWorkingCapital(fin, period.key);
    const priorNwc = previous ? netWorkingCapital(fin, previous.key) : null;
    const changeInNwc = nwc !== null && priorNwc !== null ? nwc - priorNwc : null;

    // Reconstruct historical UFCF on the same definition the forecast uses, so
    // the two are directly comparable rather than merely similar.
    const taxRate = pretax !== null && pretax > 0 && tax !== null ? tax / pretax : null;
    const nopat = ebit !== null && taxRate !== null ? ebit - (ebit > 0 ? ebit * taxRate : 0) : null;
    const ufcf =
      nopat !== null && da !== null && capex !== null && changeInNwc !== null
        ? nopat + da - capex - changeInNwc
        : null;

    return {
      fiscalYear: period.fiscalYear,
      periodEnd: period.end,
      revenue,
      revenueGrowth:
        revenue !== null && priorRevenue !== null && priorRevenue > 0
          ? revenue / priorRevenue - 1
          : null,
      ebit,
      operatingMargin: revenue !== null && revenue !== 0 && ebit !== null ? ebit / revenue : null,
      taxRate,
      da,
      capex,
      changeInNwc,
      ufcf,
    };
  });
}

/**
 * The facts a model is anchored to.
 *
 * Diluted share count comes from the income statement's weighted average rather
 * than the balance-sheet instant: the weighted figure is the one earnings per
 * share is struck on, and it is the count filers report most consistently.
 */
export function buildAnchor(data: CompanyData): DcfAnchor {
  const { financials, prices, balanceSheet } = data;
  const latest = financials.annual.at(-1) ?? null;
  const period = latest?.key ?? null;

  const get = (key: LineItemKey) => (period ? factValue(financials, key, period) : null);

  // The equity bridge reads from the most recent reported balance sheet — the
  // latest 10-Q where one exists — rather than the last fiscal year end, so net
  // debt is as close to the market price date as filings allow. The income
  // statement base stays annual: a fiscal year is the right unit to forecast
  // from, and mixing a stub period into the base would distort growth.
  const classification = classifyCompany(financials.profile);

  const shares = resolveValuationShares(financials, {
    latestQuarterKey: financials.quarterly.at(-1)?.key ?? null,
    latestAnnualKey: latest?.key ?? null,
    splits: data.prices?.splits ?? null,
  });

  return {
    ticker: financials.profile.ticker,
    companyName: financials.profile.name,
    baseRevenue: get("revenue"),
    baseFiscalYear: latest?.fiscalYear ?? null,
    basePeriodEnd: latest?.end ?? null,
    netDebt: balanceSheet?.netDebt ?? null,
    totalDebt: balanceSheet?.totalDebt ?? null,
    cashAndInvestments: balanceSheet?.cashAndInvestments ?? null,
    balanceSheetDate: balanceSheet?.asOf ?? null,
    balanceSheetForm: balanceSheet?.form ?? null,
    priceDate: prices?.asOf ?? null,
    minorityInterest: balanceSheet?.minorityInterest ?? null,
    // Resolved through a documented hierarchy rather than one fixed concept, so
    // a filer that reports no us-gaap diluted count can still be valued from its
    // cover-page share count, with the measure used stated on screen.
    dilutedShares: shares.value,
    dilutedSharesBasis: shares.basis,
    sharesResolution: shares,
    currentSharesOutstanding: balanceSheet?.sharesOutstanding ?? null,
    currentPrice: prices?.latest ?? null,
    classification,
    isFinancialSector: classification.dcfApplicability !== "appropriate",
    sicDescription: financials.profile.sicDescription ?? null,
  };
}

/** Defaults derived from history, with the fallback used when history is unusable. */
export interface DerivedDefaults {
  assumptions: YearAssumptions;
  /** Fields that fell back to a generic default because history didn't support one. */
  fallbacks: string[];
}

/**
 * Seed forecast assumptions from the last few reported years.
 *
 * Medians rather than means, so a single distorted year — a write-off, a
 * pandemic, a spin-off — does not set the forecast. Each value is clamped to a
 * defensible range, and anything the history cannot support falls back to a
 * stated generic and is reported in `fallbacks` so the UI can mark it.
 */
export function deriveDefaults(history: HistoricalYear[]): DerivedDefaults {
  const recent = history.slice(-LOOKBACK_YEARS);
  const fallbacks: string[] = [];

  const pick = (
    field: string,
    derived: number | null,
    fallback: number,
  ): number => {
    if (derived === null) {
      fallbacks.push(field);
      return fallback;
    }
    return derived;
  };

  // Growth is capped well below recent hypergrowth: projecting 60% growth for
  // five straight years is a statement no median should make on its own.
  const growth = clamp(median(recent.map((y) => y.revenueGrowth)), -0.1, 0.25);

  const margin = clamp(median(recent.map((y) => y.operatingMargin)), -0.5, 0.6);

  // Effective rates outside this band are artifacts of one-off items rather than
  // a sustainable cash tax rate.
  const taxRate = clamp(median(recent.map((y) => y.taxRate)), 0, 0.4);

  const daPct = clamp(
    median(recent.map((y) => (y.da !== null && y.revenue ? y.da / y.revenue : null))),
    0,
    0.3,
  );

  const capexPct = clamp(
    median(recent.map((y) => (y.capex !== null && y.revenue ? y.capex / y.revenue : null))),
    0,
    0.4,
  );

  // Working capital intensity measured against incremental revenue, matching how
  // the engine applies it. Years without a revenue change are skipped rather
  // than dividing by zero.
  const nwcPct = clamp(
    median(
      recent.map((y, i) => {
        const prior = recent[i - 1];
        if (!prior || y.changeInNwc === null || y.revenue === null || prior.revenue === null) {
          return null;
        }
        const revenueChange = y.revenue - prior.revenue;
        if (Math.abs(revenueChange) < 1) return null;
        return y.changeInNwc / revenueChange;
      }),
    ),
    -0.5,
    0.5,
  );

  return {
    assumptions: {
      revenueGrowth: pick("revenueGrowth", growth, 0.05),
      operatingMargin: pick("operatingMargin", margin, 0.15),
      // 21% is the US federal statutory rate — the honest stand-in when the
      // effective rate is unusable, as it is in loss years.
      taxRate: pick("taxRate", taxRate, 0.21),
      daPctRevenue: pick("daPctRevenue", daPct, 0.04),
      capexPctRevenue: pick("capexPctRevenue", capexPct, 0.05),
      nwcPctRevenueChange: pick("nwcPctRevenueChange", nwcPct, 0.05),
    },
    fallbacks,
  };
}

/**
 * Fallback discount rate used only when the calculated WACC cannot be built.
 *
 * Explicitly labelled in the UI as a stand-in rather than a computed figure, so
 * it is never mistaken for the CAPM result.
 */
export const DEFAULT_WACC = 0.09;

/**
 * Assemble WACC inputs from filings, market data and user judgement.
 *
 * Only two inputs are genuinely sourceable today: capital-structure weights from
 * the balance sheet and market data, and the cost of debt implied by interest
 * expense over average debt. Beta and the equity risk premium require a returns
 * regression against an index and a market-wide premium estimate, neither of
 * which the platform retrieves — so they arrive as user judgement, or as
 * `missing` when the user has not supplied them. Nothing is silently defaulted.
 */
export function buildWaccInputs(
  data: CompanyData,
  overrides: { riskFreeRate?: number | null; equityRiskPremium?: number | null; beta?: number | null } = {},
): WaccInputs {
  const { financials, balanceSheet, marketCap } = data;
  const annual = financials.annual;
  const latest = annual.at(-1);
  const previous = annual.at(-2);

  const get = (key: LineItemKey, period: string | undefined) =>
    period ? factValue(financials, key, period) : null;

  const interestExpense = get("interestExpense", latest?.key);
  const closingDebt = balanceSheet?.totalDebt ?? null;
  const openingDebt =
    previous === undefined
      ? null
      : resolveNetDebt({
          get: (key) => get(key, previous.key),
          filerReportsDebt: filerReportsDebt(financials.facts),
        }).totalDebt;

  const costOfDebt = impliedCostOfDebt(interestExpense, openingDebt, closingDebt);

  const pretax = get("pretaxIncome", latest?.key);
  const tax = get("incomeTaxExpense", latest?.key);
  const effectiveTaxRate =
    pretax !== null && pretax > 0 && tax !== null ? clamp(tax / pretax, 0, 0.4) : null;

  return {
    riskFreeRate: {
      value: overrides.riskFreeRate ?? null,
      source: overrides.riskFreeRate != null ? "userEntered" : "missing",
      note:
        overrides.riskFreeRate != null
          ? "Supplied by user"
          : "No Treasury yield feed is wired in — enter the current 10-year yield",
    },
    equityRiskPremium: {
      value: overrides.equityRiskPremium ?? null,
      source: overrides.equityRiskPremium != null ? "userEntered" : "missing",
      note:
        overrides.equityRiskPremium != null
          ? "Supplied by user"
          : "No free source for a current market ERP — a common range is 4.5% to 5.5%",
    },
    leveredBeta: {
      value: overrides.beta ?? null,
      source: overrides.beta != null ? "userEntered" : "missing",
      note:
        overrides.beta != null
          ? "Supplied by user"
          : "Requires a returns regression against an index; index history is not retrieved",
    },
    equityValue: {
      value: marketCap,
      source: marketCap !== null ? "marketData" : "missing",
      note: "Share price × shares outstanding from the latest balance sheet",
    },
    debtValue: {
      value: closingDebt,
      source: closingDebt !== null ? "reported" : "missing",
      note: balanceSheet ? `Total debt per the ${balanceSheet.form} dated ${balanceSheet.asOf}` : "No balance sheet available",
    },
    preTaxCostOfDebt: {
      value: costOfDebt,
      source: costOfDebt !== null ? "calculated" : "missing",
      note:
        costOfDebt !== null
          ? "Interest expense ÷ average total debt over the fiscal year"
          : "Interest expense or debt balances unavailable, or the implied rate was outside a plausible range",
    },
    taxRate: {
      value: effectiveTaxRate,
      source: effectiveTaxRate !== null ? "calculated" : "missing",
      note:
        effectiveTaxRate !== null
          ? "Effective rate: income tax expense ÷ pretax income"
          : "Effective rate unusable, typically because pretax income was negative",
    },
  };
}

/** Roughly long-run nominal GDP growth; a perpetuity above it implies eventually consuming the economy. */
export const DEFAULT_TERMINAL_GROWTH = 0.025;
