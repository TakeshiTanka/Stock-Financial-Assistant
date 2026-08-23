import { unstable_cache } from "next/cache";
import {
  CACHE_VERSION,
  ONE_WEEK,
  THIRTY_DAYS,
  readCache,
  readCacheStale,
  writeCache,
} from "@/lib/cache";
import { withNextDataCache } from "@/lib/next-data-cache";
import { SingleFlight } from "@/lib/single-flight";
import type { TickerRecord } from "@/lib/types";
import { secFetchJson } from "./client";
import { overrideForTicker } from "./entity-overrides";

interface RawTickerEntry {
  cik_str: number;
  ticker: string;
  title: string;
}

const CACHE_NS = "sec";
const CACHE_KEY = "company_tickers";

let memo: TickerRecord[] | null = null;
const tickerFlight = new SingleFlight();

export class TickerDirectoryUnavailableError extends Error {
  constructor() {
    super("SEC ticker directory is temporarily unavailable");
    this.name = "TickerDirectoryUnavailableError";
  }
}

function toRecords(raw: Record<string, RawTickerEntry>): TickerRecord[] {
  return Object.values(raw)
    .filter((e) => e?.ticker && e?.cik_str)
    .map((e) => ({
      ticker: String(e.ticker).toUpperCase(),
      cik: String(e.cik_str).padStart(10, "0"),
      name: e.title,
    }));
}

/** The full list of SEC-registered tickers (~10k). One small file, cached a week. */
export async function loadTickers(): Promise<TickerRecord[]> {
  if (memo) return memo;
  memo = await tickerFlight.run("directory", () =>
    withNextDataCache(loadTickerDirectoryShared, loadTickerDirectory),
  );
  return memo;
}

const loadTickerDirectoryShared = unstable_cache(
  loadTickerDirectory,
  [CACHE_VERSION, "ticker-directory"],
  { revalidate: ONE_WEEK / 1_000, tags: ["ticker-directory"] },
);

async function loadTickerDirectory(): Promise<TickerRecord[]> {
  const cached = await readCache<TickerRecord[]>(CACHE_NS, CACHE_KEY, ONE_WEEK);
  if (cached) return cached;

  try {
    const raw = await secFetchJson<Record<string, RawTickerEntry>>(
      "https://www.sec.gov/files/company_tickers.json",
    );
    if (raw) {
      const records = toRecords(raw);
      await writeCache(CACHE_NS, CACHE_KEY, records);
      return records;
    }
  } catch {
    // Fall through to a stale copy rather than failing search entirely.
  }

  const stale = await readCacheStale<TickerRecord[]>(CACHE_NS, CACHE_KEY, THIRTY_DAYS);
  if (stale) return stale;
  throw new TickerDirectoryUnavailableError();
}

/**
 * Class shares are written inconsistently across sources — SEC's own directory
 * uses BRK-B, while quote sites and analysts write BRK.B. Both resolve here.
 */
function normalizeSymbol(symbol: string): string {
  return symbol.toUpperCase().replace(/[.\-\s]/g, "");
}

export async function lookupTicker(symbol: string): Promise<TickerRecord | null> {
  const records = await loadTickers();
  const target = symbol.toUpperCase();
  const normalized = normalizeSymbol(symbol);

  const exact = records.find((r) => r.ticker === target);
  const loose = exact ?? records.find((r) => normalizeSymbol(r.ticker) === normalized);
  if (!loose) return null;

  // Redirect to the predecessor entity when a reorganization has moved the
  // ticker to a new CIK that holds none of the history.
  const override = overrideForTicker(loose.ticker);
  return override ? { ...loose, cik: override.cik } : loose;
}

/**
 * Rank search results so an exact ticker match always wins, then ticker prefix,
 * then name matches — typing "AA" should surface AA before AAOI or Aaron's.
 */
export async function searchTickers(query: string, limit = 12): Promise<TickerRecord[]> {
  const q = query.trim().toUpperCase();
  if (!q) return [];
  const records = await loadTickers();

  const scored: Array<{ record: TickerRecord; score: number }> = [];
  for (const record of records) {
    const ticker = record.ticker;
    const name = record.name.toUpperCase();
    let score = -1;

    if (ticker === q) score = 0;
    else if (ticker.startsWith(q)) score = 1;
    else if (name.startsWith(q)) score = 2;
    else if (ticker.includes(q)) score = 3;
    else if (name.includes(q)) score = 4;

    if (score >= 0) scored.push({ record, score });
  }

  scored.sort(
    (a, b) =>
      a.score - b.score ||
      a.record.ticker.length - b.record.ticker.length ||
      a.record.ticker.localeCompare(b.record.ticker),
  );
  return scored.slice(0, limit).map((s) => s.record);
}
