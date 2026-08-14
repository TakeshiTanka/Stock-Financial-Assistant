import { ONE_DAY, readCache, readCacheStale, writeCache } from "@/lib/cache";
import type { CompanyProfile, Financials } from "@/lib/types";
import { secFetchJson } from "./client";
import { normalizeCompanyFacts, type CompanyFacts } from "./normalize";
import { lookupTicker } from "./tickers";

export class TickerNotFoundError extends Error {
  constructor(readonly ticker: string) {
    super(`No SEC filer found for ticker "${ticker}"`);
    this.name = "TickerNotFoundError";
  }
}

export class NoFinancialDataError extends Error {
  constructor(readonly ticker: string) {
    super(`SEC has no XBRL financial data for "${ticker}"`);
    this.name = "NoFinancialDataError";
  }
}

interface Submissions {
  cik: string;
  name: string;
  sic?: string;
  sicDescription?: string;
  fiscalYearEnd?: string;
  exchanges?: string[];
  tickers?: string[];
  filings?: {
    recent?: {
      accessionNumber: string[];
      filingDate: string[];
      form: string[];
      primaryDocument: string[];
      reportDate: string[];
    };
  };
}

export interface FilingRecord {
  form: string;
  filingDate: string;
  reportDate: string;
  accession: string;
  url: string;
}

async function fetchSubmissions(cik: string): Promise<Submissions | null> {
  return secFetchJson<Submissions>(`https://data.sec.gov/submissions/CIK${cik}.json`);
}

/**
 * Load a company's full financial history.
 *
 * Uses the `companyfacts` endpoint, which returns every XBRL fact the filer has
 * ever submitted in a single response — one request instead of one per concept.
 */
export async function getFinancials(ticker: string): Promise<Financials> {
  const symbol = ticker.toUpperCase();
  const cached = await readCache<Financials>("financials", symbol, ONE_DAY);
  if (cached) return cached;

  const record = await lookupTicker(symbol);
  if (!record) throw new TickerNotFoundError(symbol);

  let companyFacts: CompanyFacts | null;
  let submissions: Submissions | null;
  try {
    [companyFacts, submissions] = await Promise.all([
      secFetchJson<CompanyFacts>(`https://data.sec.gov/api/xbrl/companyfacts/CIK${record.cik}.json`),
      fetchSubmissions(record.cik),
    ]);
  } catch (err) {
    // Serving yesterday's filings beats showing an error page — SEC data is
    // static once filed, so a stale copy is still correct.
    const stale = await readCacheStale<Financials>("financials", symbol);
    if (stale) return stale;
    throw err;
  }

  if (!companyFacts?.facts) throw new NoFinancialDataError(symbol);

  const { annual, quarterly, facts } = normalizeCompanyFacts(companyFacts);
  if (!annual.length && !quarterly.length) throw new NoFinancialDataError(symbol);

  const profile: CompanyProfile = {
    cik: record.cik,
    ticker: symbol,
    name: submissions?.name || companyFacts.entityName || record.name,
    sic: submissions?.sic,
    sicDescription: submissions?.sicDescription,
    exchange: submissions?.exchanges?.[0],
    fiscalYearEnd: submissions?.fiscalYearEnd,
  };

  const result: Financials = {
    profile,
    annual,
    quarterly,
    facts,
    fetchedAt: new Date().toISOString(),
  };

  await writeCache("financials", symbol, result);
  return result;
}

/** Recent 10-K/10-Q/8-K filings with links into EDGAR. */
export async function getFilings(ticker: string, forms = ["10-K", "10-Q", "8-K"]): Promise<FilingRecord[]> {
  const symbol = ticker.toUpperCase();
  const cached = await readCache<FilingRecord[]>("filings", symbol, ONE_DAY);
  if (cached) return cached;

  const record = await lookupTicker(symbol);
  if (!record) throw new TickerNotFoundError(symbol);

  const submissions = await fetchSubmissions(record.cik);
  const recent = submissions?.filings?.recent;
  if (!recent) return [];

  const cikNum = String(Number(record.cik));
  const out: FilingRecord[] = [];
  for (let i = 0; i < recent.form.length; i++) {
    const form = recent.form[i];
    if (!forms.some((f) => form === f || form.startsWith(`${f}/`))) continue;
    const accession = recent.accessionNumber[i];
    const bare = accession.replace(/-/g, "");
    out.push({
      form,
      filingDate: recent.filingDate[i],
      reportDate: recent.reportDate[i],
      accession,
      url: `https://www.sec.gov/Archives/edgar/data/${cikNum}/${bare}/${recent.primaryDocument[i]}`,
    });
  }

  const limited = out.slice(0, 40);
  await writeCache("filings", symbol, limited);
  return limited;
}
