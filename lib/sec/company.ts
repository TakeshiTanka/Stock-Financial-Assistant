import { unstable_cache } from "next/cache";
import { CACHE_VERSION, ONE_DAY, ONE_WEEK, readCache, readCacheStale, writeCache } from "@/lib/cache";
import { withNextDataCache } from "@/lib/next-data-cache";
import { SingleFlight } from "@/lib/single-flight";
import type {
  CompanyAddress,
  CompanyProfile,
  FactTable,
  Financials,
  FormerCompanyName,
} from "@/lib/types";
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
  stateOfIncorporation?: string;
  stateOfIncorporationDescription?: string;
  exchanges?: string[];
  tickers?: string[];
  addresses?: {
    business?: CompanyAddress;
  };
  formerNames?: FormerCompanyName[];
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

const financialsFlight = new SingleFlight();
const filingsFlight = new SingleFlight();
// Quarterly derivation lineage changed the serialized Financials schema. Keep
// the migration scoped to normalized financials so ticker, price, and filing
// caches are not invalidated by an accounting-model release.
const FINANCIALS_CACHE_NAMESPACE = "financials-quarterly-v1";

/**
 * Load a company's full financial history.
 *
 * Uses the `companyfacts` endpoint, which returns every XBRL fact the filer has
 * ever submitted in a single response — one request instead of one per concept.
 */
const loadFinancialsShared = unstable_cache(
  loadFinancials,
  [CACHE_VERSION, FINANCIALS_CACHE_NAMESPACE],
  {
  revalidate: ONE_DAY / 1_000,
  tags: ["financials"],
  },
);

export function getFinancials(ticker: string): Promise<Financials> {
  const symbol = ticker.toUpperCase();
  return financialsFlight.run(symbol, () =>
    withNextDataCache(() => loadFinancialsShared(symbol), () => loadFinancials(symbol)),
  );
}

async function loadFinancials(symbol: string): Promise<Financials> {
  const cached = await readCache<Financials>(FINANCIALS_CACHE_NAMESPACE, symbol, ONE_DAY);
  if (cached) return cached;

  const record = await lookupTicker(symbol);
  if (!record) throw new TickerNotFoundError(symbol);

  try {
    const [companyFacts, submissions] = await Promise.all([
      secFetchJson<CompanyFacts>(`https://data.sec.gov/api/xbrl/companyfacts/CIK${record.cik}.json`),
      fetchSubmissions(record.cik).catch(() => null),
    ]);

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
      stateOfIncorporation: submissions?.stateOfIncorporation,
      stateOfIncorporationDescription: submissions?.stateOfIncorporationDescription,
      businessAddress: hasAddress(submissions?.addresses?.business)
        ? submissions?.addresses?.business
        : undefined,
      formerNames: formerNamesOf(submissions?.formerNames),
    };

    const result: Financials = {
      profile,
      annual,
      quarterly,
      facts,
      fetchedAt: new Date().toISOString(),
      stale: false,
    };

    await writeCache(FINANCIALS_CACHE_NAMESPACE, symbol, result);
    return result;
  } catch (error) {
    const stale = await readCacheStale<Financials>(
      FINANCIALS_CACHE_NAMESPACE,
      symbol,
      ONE_WEEK,
    );
    if (stale) return { ...stale, stale: true };

    const legacy = await readCacheStale<Financials>("financials", symbol, ONE_WEEK);
    if (legacy) return legacyQuarterlyFallback(legacy);
    throw error;
  }
}

/**
 * Keep a prior-schema cache useful during an upstream outage without exposing
 * reconstructed quarter values whose source inputs were never serialized.
 * Direct quarters and every annual value survive; legacy derived quarter cells
 * become missing until a fresh normalized payload can establish full lineage.
 */
export function legacyQuarterlyFallback(financials: Financials): Financials {
  const facts: FactTable = {};
  for (const [lineItem, values] of Object.entries(financials.facts)) {
    const retained = Object.fromEntries(
      Object.entries(values ?? {}).filter(
        ([period, fact]) => !period.startsWith("Q:") || !fact.derived || Boolean(fact.derivation),
      ),
    );
    if (Object.keys(retained).length) facts[lineItem as keyof FactTable] = retained;
  }
  return { ...financials, facts, stale: true };
}

function hasAddress(address: CompanyAddress | undefined): address is CompanyAddress {
  return Boolean(
    address &&
      [address.street1, address.street2, address.city, address.stateOrCountry, address.zipCode].some(
        (part) => part?.trim(),
      ),
  );
}

function formerNamesOf(names: FormerCompanyName[] | undefined): FormerCompanyName[] | undefined {
  const reported = names?.filter((former) => former.name.trim()) ?? [];
  return reported.length ? reported : undefined;
}

/** Recent 10-K/10-Q/8-K filings with links into EDGAR. */
const loadFilingsShared = unstable_cache(loadFilings, [CACHE_VERSION, "filings"], {
  revalidate: ONE_DAY / 1_000,
  tags: ["filings"],
});

export function getFilings(
  ticker: string,
  forms = ["10-K", "10-Q", "8-K"],
): Promise<FilingRecord[]> {
  const symbol = ticker.toUpperCase();
  return filingsFlight.run(`${symbol}:${forms.join(",")}`, () =>
    withNextDataCache(
      () => loadFilingsShared(symbol, forms),
      () => loadFilings(symbol, forms),
    ),
  );
}

async function loadFilings(symbol: string, forms: string[]): Promise<FilingRecord[]> {
  const cached = await readCache<FilingRecord[]>("filings", symbol, ONE_DAY);
  if (cached) return cached;

  const record = await lookupTicker(symbol);
  if (!record) throw new TickerNotFoundError(symbol);

  let submissions: Submissions | null;
  try {
    submissions = await fetchSubmissions(record.cik);
  } catch (error) {
    const stale = await readCacheStale<FilingRecord[]>("filings", symbol, ONE_WEEK);
    if (stale) return stale;
    throw error;
  }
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
