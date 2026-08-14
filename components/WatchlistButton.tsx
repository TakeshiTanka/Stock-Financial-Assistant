"use client";

import { useSyncExternalStore } from "react";
import {
  addToWatchlist,
  getServerSnapshot,
  getSnapshot,
  removeFromWatchlist,
  subscribe,
} from "@/lib/watchlist";

export function WatchlistButton({ ticker, name }: { ticker: string; name: string }) {
  // The server snapshot is always empty, so the first client render matches the
  // markup and React reconciles to the real value without a hydration mismatch.
  const entries = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const saved = entries.some((e) => e.ticker === ticker);

  return (
    <button
      type="button"
      onClick={() => (saved ? removeFromWatchlist(ticker) : addToWatchlist(ticker, name))}
      className={`rounded border px-2.5 py-1 text-[12px] font-medium transition-colors ${
        saved
          ? "border-accent bg-accent-soft text-accent"
          : "border-border bg-surface text-ink-muted hover:border-border-strong hover:text-ink"
      }`}
    >
      {saved ? "✓ In watchlist" : "+ Watchlist"}
    </button>
  );
}
