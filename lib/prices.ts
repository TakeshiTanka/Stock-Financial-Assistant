import { unstable_cache } from "next/cache";
import { CACHE_VERSION, ONE_DAY, ONE_WEEK, readCache, readCacheStale, writeCache } from "@/lib/cache";
import { equityToEnterpriseValue } from "@/lib/enterprise-value";
import type { SplitEvent } from "@/lib/corporate-actions";
import { withNextDataCache } from "@/lib/next-data-cache";
import { SingleFlight } from "@/lib/single-flight";
import type { PriceHistory, PricePoint } from "@/lib/types";

/**
 * End-of-day price history and corporate actions.
 *
 * Prices are the one thing SEC filings don't provide, and every free source with
 * a formal API requires registration. This uses Yahoo's public chart endpoint,
 * which needs no key — but it is undocumented and unversioned, so it is treated
 * as strictly supplementary: every caller must still render if it returns null,
 * and swapping in a keyed provider means changing only `fetchPrices` below.
 *
 * The series arrives already adjusted for splits and dividends. Verified
 * empirically: on the day before Apple's 4-for-1 the raw and adjusted closes
 * differ by 3%, not 4x. Applying our own split factor to prices would therefore
 * double-adjust them, so the adjustment layer never touches this series — it
 * only restates SEC-reported per-share figures, which are as-filed.
 */
const SOURCE = "Yahoo Finance (end of day, split-adjusted)";
const priceFlight = new SingleFlight();

interface YahooChart {
  chart?: {
    result?: Array<{
      meta?: { regularMarketPrice?: number; currency?: string };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{ close?: Array<number | null>; volume?: Array<number | null> }>;
        adjclose?: Array<{ adjclose?: Array<number | null> }>;
      };
      events?: {
        splits?: Record<
          string,
          { date: number; numerator: number; denominator: number; splitRatio?: string }
        >;
      };
    }>;
    error?: unknown;
  };
}

async function fetchPrices(
  symbol: string,
): Promise<{ points: PricePoint[]; latest: number | null; splits: SplitEvent[] } | null> {
  // SEC lists class shares with a dot (BRK.B); Yahoo expects a hyphen (BRK-B).
  const yahooSymbol = symbol.replace(/\./g, "-");
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    yahooSymbol,
  )}?range=10y&interval=1d&events=split`;

  let payload: YahooChart;
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
      cache: "no-store",
      // Prices are supplementary; a slow quote source must never hold up a page
      // that can render its financials without one.
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return null;
    payload = (await res.json()) as YahooChart;
  } catch {
    return null;
  }

  const result = payload.chart?.result?.[0];
  const timestamps = result?.timestamp;
  if (!result || !timestamps?.length) return null;

  const adjusted = result.indicators?.adjclose?.[0]?.adjclose;
  const raw = result.indicators?.quote?.[0]?.close;
  const volumes = result.indicators?.quote?.[0]?.volume;
  const closes = adjusted ?? raw;
  if (!closes) return null;

  const points: PricePoint[] = [];
  for (let i = 0; i < timestamps.length; i++) {
    const close = closes[i];
    // Yahoo pads holidays and halted sessions with nulls; drop them rather than
    // letting a gap render as a drop to zero.
    if (close === null || close === undefined || !Number.isFinite(close)) continue;
    const volume = volumes?.[i];
    points.push({
      date: new Date(timestamps[i] * 1000).toISOString().slice(0, 10),
      close,
      volume: typeof volume === "number" && Number.isFinite(volume) ? volume : undefined,
    });
  }
  if (!points.length) return null;

  // Split events come from the same request as the prices — no second provider
  // is introduced for corporate actions.
  const splits: SplitEvent[] = Object.values(result.events?.splits ?? {})
    .filter((s) => s.numerator > 0 && s.denominator > 0)
    .map((s) => ({
      date: new Date(s.date * 1000).toISOString().slice(0, 10),
      numerator: s.numerator,
      denominator: s.denominator,
      factor: s.numerator / s.denominator,
      source: SOURCE,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    points,
    latest: result.meta?.regularMarketPrice ?? points.at(-1)?.close ?? null,
    splits,
  };
}

const loadPriceHistoryShared = unstable_cache(loadPriceHistory, [CACHE_VERSION, "prices"], {
  revalidate: ONE_DAY / 1_000,
  tags: ["prices"],
});

export function getPriceHistory(ticker: string): Promise<PriceHistory | null> {
  const symbol = ticker.toUpperCase();
  return priceFlight.run(symbol, () =>
    withNextDataCache(() => loadPriceHistoryShared(symbol), () => loadPriceHistory(symbol)),
  );
}

async function loadPriceHistory(symbol: string): Promise<PriceHistory | null> {
  const cached = await readCache<PriceHistory>("prices", symbol, ONE_DAY);
  if (cached) return cached;

  const fetched = await fetchPrices(symbol);
  if (!fetched) return readCacheStale<PriceHistory>("prices", symbol, ONE_WEEK);

  const { points, latest, splits } = fetched;
  const yearAgoDate = new Date(Date.now() - 365 * ONE_DAY).toISOString().slice(0, 10);
  const yearAgo = points.find((p) => p.date >= yearAgoDate)?.close ?? null;

  const history: PriceHistory = {
    ticker: symbol,
    points,
    latest,
    asOf: points.at(-1)?.date ?? null,
    splits,
    change1y: latest !== null && yearAgo ? latest / yearAgo - 1 : null,
    source: SOURCE,
    fetchedAt: new Date().toISOString(),
  };

  await writeCache("prices", symbol, history);
  return history;
}

/**
 * Market capitalization and enterprise value.
 *
 * Both are computed here rather than sourced, since the inputs (price, share
 * count, debt, cash) all come from data we already hold. Share count is the most
 * recent figure on the balance sheet, so market cap moves with price but lags
 * share issuance until the next filing.
 */
export function deriveValuation(input: {
  price: number | null;
  sharesOutstanding: number | null;
  totalDebt: number | null;
  cash: number | null;
  /** Book value of noncontrolling interests, added per the standard EV bridge. */
  minorityInterest?: number | null;
}): { marketCap: number | null; enterpriseValue: number | null } {
  const { price, sharesOutstanding, totalDebt, cash, minorityInterest = null } = input;
  if (price === null || sharesOutstanding === null || sharesOutstanding <= 0) {
    return { marketCap: null, enterpriseValue: null };
  }

  const marketCap = price * sharesOutstanding;

  // Debt and cash are required, not optional. Defaulting an unknown to zero
  // produced an enterprise value indistinguishable from a debt-free company's,
  // with nothing on screen to say the figure was built on a guess.
  if (totalDebt === null || cash === null) {
    return { marketCap, enterpriseValue: null };
  }

  // Noncontrolling interests are added because enterprise value covers the whole
  // consolidated entity while market capitalization only covers the parent's
  // share. Omitting it understated NextEra by $11.9B and Prologis by $4.6B.
  const enterpriseValue = equityToEnterpriseValue({
    equityValue: marketCap,
    netDebt: totalDebt - cash,
    minorityInterest,
  });
  return { marketCap, enterpriseValue };
}
