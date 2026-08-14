import { notFound } from "next/navigation";
import { cache } from "react";
import { latestBalanceSheet, type BalanceSheetSnapshot } from "@/lib/balance-sheet";
import { getPriceHistory, deriveValuation } from "@/lib/prices";
import {
  NoFinancialDataError,
  TickerNotFoundError,
  getFilings,
  getFinancials,
} from "@/lib/sec/company";
import type { Financials, PriceHistory } from "@/lib/types";

export interface CompanyData {
  financials: Financials;
  prices: PriceHistory | null;
  marketCap: number | null;
  enterpriseValue: number | null;
  /** Period key of the most recent annual report. */
  latestAnnual: string | null;
  /** The single reporting date every capital-structure figure was read from. */
  balanceSheet: BalanceSheetSnapshot | null;
}

/**
 * Loads everything a company page needs.
 *
 * Wrapped in React's `cache` so a layout and its nested page share one load per
 * request instead of each fetching independently.
 */
export const loadCompany = cache(async (ticker: string): Promise<CompanyData> => {
  const [financials, prices] = await Promise.all([
    getFinancials(ticker),
    // A price outage must not take down the financials, which are the point.
    getPriceHistory(ticker).catch(() => null),
  ]);

  const latestAnnual = financials.annual.at(-1)?.key ?? null;

  // Every capital-structure input comes from one reporting date. Reading shares
  // from the latest 10-Q while taking debt and cash from the last 10-K mixed
  // figures up to three quarters apart into a single enterprise value.
  const balanceSheet = latestBalanceSheet(financials);

  const shares =
    balanceSheet?.sharesOutstanding ??
    (latestAnnual ? financials.facts.sharesDiluted?.[latestAnnual]?.value ?? null : null);

  const { marketCap, enterpriseValue } = deriveValuation({
    price: prices?.latest ?? null,
    sharesOutstanding: shares,
    totalDebt: balanceSheet?.totalDebt ?? null,
    cash: balanceSheet?.cashAndInvestments ?? null,
    minorityInterest: balanceSheet?.minorityInterest ?? null,
  });

  return { financials, prices, marketCap, enterpriseValue, latestAnnual, balanceSheet };
});

/**
 * Load a company, rendering the not-found page when it doesn't exist.
 *
 * Every route segment must go through this rather than `loadCompany` directly.
 * `loadCompany` is `cache()`-wrapped, so an unknown ticker leaves a single
 * rejected promise that each segment re-throws: the layout would call
 * `notFound()` while the page beneath it threw the same error uncaught, turning
 * one bad URL into a stack of logged errors. Catching in one shared place means
 * a missing ticker is a 404, not a crash.
 */
export async function loadCompanyOrNotFound(ticker: string): Promise<CompanyData> {
  try {
    return await loadCompany(ticker);
  } catch (error) {
    if (error instanceof TickerNotFoundError || error instanceof NoFinancialDataError) notFound();
    throw error;
  }
}

export const loadFilings = cache(async (ticker: string) => {
  try {
    return await getFilings(ticker);
  } catch {
    return [];
  }
});
