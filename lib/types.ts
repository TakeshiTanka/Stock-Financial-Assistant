/** Shared domain types for the research platform. */

import type { SplitEvent } from "@/lib/corporate-actions";

export type PeriodType = "annual" | "quarterly";

/** A single normalized fiscal period of financial data. */
export interface Period {
  /** Stable key: "2024" for annual, "2024-Q3" for quarterly. */
  key: string;
  /** Fiscal year the period belongs to. */
  fiscalYear: number;
  /** "FY" | "Q1".."Q4" */
  fiscalPeriod: string;
  /** Period end date, ISO yyyy-mm-dd. */
  end: string;
  /** Period start date for duration concepts, ISO yyyy-mm-dd. */
  start?: string;
  /** SEC accession number of the filing this figure was first reported in. */
  accession?: string;
  /** Date the source filing was submitted. */
  filed?: string;
  /** Source form, e.g. "10-K" or "10-Q". */
  form?: string;
}

/** Every canonical line item we extract. Keys are stable across the app. */
export type LineItemKey =
  // Income statement
  | "revenue"
  | "costOfRevenue"
  | "grossProfit"
  | "researchAndDevelopment"
  | "sellingGeneralAndAdmin"
  | "operatingExpenses"
  | "operatingIncome"
  | "interestExpense"
  | "pretaxIncome"
  | "incomeTaxExpense"
  | "netIncome"
  | "epsBasic"
  | "epsDiluted"
  | "sharesBasic"
  | "sharesDiluted"
  // Balance sheet
  | "cashAndEquivalents"
  | "shortTermInvestments"
  | "receivables"
  | "inventory"
  | "totalCurrentAssets"
  | "totalAssets"
  | "accountsPayable"
  | "totalCurrentLiabilities"
  | "totalLiabilities"
  | "totalDebt"
  | "shortTermDebt"
  | "longTermDebt"
  | "totalEquity"
  | "minorityInterest"
  | "temporaryEquity"
  | "retainedEarnings"
  | "sharesOutstanding"
  | "coverPageShares"
  // Cash flow
  | "operatingCashFlow"
  | "capex"
  | "investingCashFlow"
  | "financingCashFlow"
  | "depreciationAmortization"
  | "stockBasedCompensation"
  | "dividendsPaid"
  | "buybacks"
  | "acquisitions"
  | "debtIssuedLongTerm"
  | "debtIssuedShortTerm"
  | "debtIssuedAggregate"
  | "debtRepaidLongTerm"
  | "debtRepaidShortTerm"
  | "debtRepaidAggregate";

export type Statement = "income" | "balance" | "cashflow";

/** One reported input consumed by a deterministic fact reconstruction. */
export interface FactDerivationInput {
  label: string;
  period: string;
  value: number;
  tag: string;
  start?: string;
  end?: string;
  form?: string;
  filed?: string;
  accession?: string;
}

/** Structured lineage for a normalized value reconstructed from reported facts. */
export interface FactDerivation {
  method: "ytdDifference" | "fiscalYearLessYtd";
  formula: string;
  inputs: FactDerivationInput[];
}

/** A value for one line item in one period, with provenance. */
export interface FactValue {
  value: number;
  /** The us-gaap/dei tag the number came from — shown in the UI for auditability. */
  tag: string;
  /** Reporting window start for duration facts, ISO. Absent for instants. */
  start?: string;
  /** Reporting window end, ISO. */
  end?: string;
  form?: string;
  filed?: string;
  accession?: string;
  /** True when we computed it rather than reading it directly from a filing. */
  derived?: boolean;
  /** Reported facts and operation used to reconstruct this value. */
  derivation?: FactDerivation;
}

/** Financial data for one company, organized as line item -> period key -> value. */
export type FactTable = Partial<Record<LineItemKey, Record<string, FactValue>>>;

export interface CompanyAddress {
  street1?: string;
  street2?: string;
  city?: string;
  stateOrCountry?: string;
  stateOrCountryDescription?: string;
  zipCode?: string;
  country?: string;
}

export interface FormerCompanyName {
  name: string;
  from?: string;
  to?: string;
}

export interface CompanyProfile {
  cik: string;
  ticker: string;
  name: string;
  sic?: string;
  sicDescription?: string;
  exchange?: string;
  fiscalYearEnd?: string;
  stateOfIncorporation?: string;
  stateOfIncorporationDescription?: string;
  businessAddress?: CompanyAddress;
  formerNames?: FormerCompanyName[];
}

export interface Financials {
  profile: CompanyProfile;
  /** Periods sorted oldest -> newest. */
  annual: Period[];
  quarterly: Period[];
  facts: FactTable;
  /** When this payload was assembled. */
  fetchedAt: string;
  /** True only when a bounded stale-if-error fallback was required. */
  stale?: boolean;
}

export interface PricePoint {
  date: string;
  close: number;
  volume?: number;
}

export interface PriceHistory {
  ticker: string;
  points: PricePoint[];
  latest: number | null;
  /** Observation date of `latest`, ISO. Lets staleness against filings be shown. */
  asOf: string | null;
  /** Percent change over the trailing window, as a fraction. */
  change1y: number | null;
  /**
   * Splits reported by the price source, oldest first.
   *
   * Null means the split history could not be retrieved — distinct from an
   * empty array, which is a positive finding that the company has never split.
   */
  splits: SplitEvent[] | null;
  source: string;
  fetchedAt: string;
}

export interface TickerRecord {
  ticker: string;
  cik: string;
  name: string;
}
