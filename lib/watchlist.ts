"use client";

/**
 * Watchlist persistence.
 *
 * Kept in localStorage rather than a database: the platform is single-user with
 * no accounts, so a server round-trip would add a backend without adding a
 * capability. Swapping in a table later means reimplementing this module and
 * nothing else.
 *
 * Exposed as an external store so components can read it with
 * `useSyncExternalStore`, which handles server/client divergence without an
 * effect that sets state on mount.
 */
export interface WatchlistEntry {
  ticker: string;
  name: string;
  addedAt: string;
}

const KEY = "equity-research:watchlist";
const EMPTY: WatchlistEntry[] = [];

// useSyncExternalStore compares snapshots by identity, so the parsed array has
// to be memoized against the raw string — parsing fresh on every read would
// return a new array each time and loop forever.
let cache: { raw: string; parsed: WatchlistEntry[] } = { raw: "[]", parsed: EMPTY };

export function subscribe(onChange: () => void): () => void {
  window.addEventListener("watchlist-change", onChange);
  // `storage` covers edits made in another tab.
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener("watchlist-change", onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function getSnapshot(): WatchlistEntry[] {
  const raw = window.localStorage.getItem(KEY) ?? "[]";
  if (raw !== cache.raw) {
    let parsed: WatchlistEntry[] = EMPTY;
    try {
      const value = JSON.parse(raw);
      if (Array.isArray(value)) parsed = value;
    } catch {
      parsed = EMPTY;
    }
    cache = { raw, parsed };
  }
  return cache.parsed;
}

/** The server has no localStorage; render as if the list were empty. */
export function getServerSnapshot(): WatchlistEntry[] {
  return EMPTY;
}

function write(entries: WatchlistEntry[]) {
  window.localStorage.setItem(KEY, JSON.stringify(entries));
  // Same-tab listeners don't receive `storage` events, so announce the change.
  window.dispatchEvent(new CustomEvent("watchlist-change"));
}

export function addToWatchlist(ticker: string, name: string) {
  const entries = getSnapshot();
  if (entries.some((e) => e.ticker === ticker)) return;
  write([...entries, { ticker, name, addedAt: new Date().toISOString() }]);
}

export function removeFromWatchlist(ticker: string) {
  write(getSnapshot().filter((e) => e.ticker !== ticker));
}
