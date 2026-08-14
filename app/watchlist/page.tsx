"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { getServerSnapshot, getSnapshot, removeFromWatchlist, subscribe } from "@/lib/watchlist";

export default function WatchlistPage() {
  const entries = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  return (
    <div className="mx-auto max-w-2xl py-6">
      <h1 className="text-[20px] font-semibold">Watchlist</h1>
      <p className="mt-1 text-[12.5px] text-ink-faint">
        Stored in this browser only — no account required.
      </p>

      {entries.length === 0 ? (
        <p className="mt-8 rounded-lg border border-border bg-surface px-4 py-8 text-center text-[13px] text-ink-muted">
          Nothing saved yet. Open a company and choose <span className="font-medium">+ Watchlist</span>.
        </p>
      ) : (
        <ul className="mt-5 overflow-hidden rounded-lg border border-border">
          {entries.map((entry) => (
            <li
              key={entry.ticker}
              className="flex items-center gap-3 border-b border-border px-4 py-2.5 last:border-0"
            >
              <Link
                href={`/company/${entry.ticker}`}
                className="w-16 shrink-0 font-mono text-[13px] font-semibold hover:text-accent"
              >
                {entry.ticker}
              </Link>
              <span className="flex-1 truncate text-[13px] text-ink-muted">{entry.name}</span>
              <button
                type="button"
                onClick={() => removeFromWatchlist(entry.ticker)}
                className="text-[12px] text-ink-faint transition-colors hover:text-negative"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
