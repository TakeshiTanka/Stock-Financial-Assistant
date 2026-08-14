/**
 * Bridges normalized SEC facts to valuation inputs.
 *
 * This is the only module that knows about `Financials`; the engine itself sees
 * plain numbers. Nothing here invents data — every field stays null when the
 * underlying filing does not support it, and the engine decides what is fatal.
 */

import type { CompanyData } from "@/lib/company-data";
import type { Financials, LineItemKey } from "@/lib/types";
import type { DcfAnchor, HistoricalYear, YearAssumptions } from "./types";

/** Number of forecast years the model projects. */
export const FORECAST_YEARS = 5;

/** How many historical years feed the default assumptions. */
const LOOKBACK_YEARS = 3;

/**
 * SIC ranges covering banks, insurers, brokers and other financials, where an
 * unlevered DCF is conceptually wrong: borrowing is an input to operations
 * rather than a financing choice, so "enterprise value" has no clean meaning.
 */
function isFinancialSic(sic: string | undefined): boolean {
  if (!sic) return false;
  const code = Number(sic);
  if (!Number.isFinite(code)) return false;
  return code >= 6000 && code <= 6799;
}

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
      nopat !== null && da !== null && capex !== null
        ? nopat + da - capex - (changeInNwc ?? 0)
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
  const { financials, prices } = data;
  const latest = financials.annual.at(-1) ?? null;
  const period = latest?.key ?? null;

  const get = (key: LineItemKey) => (period ? factValue(financials, key, period) : null);

  const shortTermDebt = get("shortTermDebt");
  const longTermDebt = get("longTermDebt");
  const cash = get("cashAndEquivalents");
  const shortTermInvestments = get("shortTermInvestments");

  // Debt and cash are each treated as absent only when neither component is
  // present; a company with long-term debt and no short-term line genuinely has
  // zero short-term debt, which is different from having no data at all.
  const totalDebt =
    shortTermDebt === null && longTermDebt === null ? null : (shortTermDebt ?? 0) + (longTermDebt ?? 0);
  const cashAndInvestments =
    cash === null && shortTermInvestments === null ? null : (cash ?? 0) + (shortTermInvestments ?? 0);

  const netDebt =
    totalDebt === null && cashAndInvestments === null
      ? null
      : (totalDebt ?? 0) - (cashAndInvestments ?? 0);

  return {
    ticker: financials.profile.ticker,
    companyName: financials.profile.name,
    baseRevenue: get("revenue"),
    baseFiscalYear: latest?.fiscalYear ?? null,
    basePeriodEnd: latest?.end ?? null,
    netDebt,
    totalDebt,
    cashAndInvestments,
    minorityInterest: get("minorityInterest"),
    dilutedShares: get("sharesDiluted") ?? get("sharesOutstanding"),
    currentPrice: prices?.latest ?? null,
    isFinancialSector: isFinancialSic(financials.profile.sic),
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
 * Default discount rate.
 *
 * A real WACC needs a levered beta, an equity risk premium and a cost of debt —
 * none of which is available without a paid data source. 9% is a mid-range
 * large-cap figure used as an explicit placeholder, and it is the first thing
 * the UI invites the user to change.
 */
export const DEFAULT_WACC = 0.09;

/** Roughly long-run nominal GDP growth; a perpetuity above it implies eventually consuming the economy. */
export const DEFAULT_TERMINAL_GROWTH = 0.025;
