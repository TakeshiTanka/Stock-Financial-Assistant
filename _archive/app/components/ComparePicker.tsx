"use client";

import { useMemo, useRef, useState, useEffect } from "react";
import stocks from "@/app/data/stocks.json";

type Stock = { symbol: string; name: string; exchange: string };

const MAX_PEERS = 4;

function searchStocks(query: string, exclude: string[]): Stock[] {
  const q = query.trim().toUpperCase();
  if (!q) return [];
  const matches: { stock: Stock; score: number }[] = [];
  for (const stock of stocks as Stock[]) {
    if (exclude.includes(stock.symbol)) continue;
    const symbol = stock.symbol.toUpperCase();
    const name = stock.name.toUpperCase();
    let score = -1;
    if (symbol === q) score = 0;
    else if (symbol.startsWith(q)) score = 1;
    else if (name.startsWith(q)) score = 2;
    else if (name.includes(q)) score = 3;
    if (score >= 0) matches.push({ stock, score });
    if (matches.length > 200) break;
  }
  matches.sort((a, b) => a.score - b.score || a.stock.symbol.localeCompare(b.stock.symbol));
  return matches.slice(0, 6).map((m) => m.stock);
}

const PEER_COLORS = ["#7ea8e0", "#d98fd9", "#e0c26a", "#79d9c0"];
export function peerColor(index: number): string {
  return PEER_COLORS[index % PEER_COLORS.length];
}

export default function ComparePicker({
  primarySymbol,
  peers,
  onAdd,
  onRemove,
}: {
  primarySymbol: string;
  peers: Stock[];
  onAdd: (stock: Stock) => void;
  onRemove: (symbol: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const results = useMemo(
    () => searchStocks(query, [primarySymbol, ...peers.map((p) => p.symbol)]),
    [query, primarySymbol, peers]
  );

  return (
    <div ref={containerRef} className="relative flex items-center gap-2">
      {peers.map((peer, i) => (
        <span
          key={peer.symbol}
          className="flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-xs font-medium text-foreground"
        >
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: peerColor(i) }} />
          {peer.symbol}
          <button onClick={() => onRemove(peer.symbol)} className="text-muted hover:text-foreground">
            ×
          </button>
        </span>
      ))}

      {peers.length < MAX_PEERS && (
        <button
          onClick={() => setOpen((v) => !v)}
          className="rounded-full border border-dashed border-border px-3 py-1 text-xs font-medium text-muted transition hover:border-foreground/40 hover:text-foreground"
        >
          + Compare
        </button>
      )}

      {open && (
        <div className="absolute right-0 top-full z-20 mt-2 w-72 rounded-xl border border-border bg-surface p-3 shadow-lg shadow-black/30">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Add a peer to compare..."
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-accent"
          />
          {results.length > 0 && (
            <ul className="mt-2 max-h-56 overflow-y-auto">
              {results.map((stock) => (
                <li key={stock.symbol}>
                  <button
                    onClick={() => {
                      onAdd(stock);
                      setQuery("");
                      setOpen(false);
                    }}
                    className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm transition hover:bg-surface-muted"
                  >
                    <span>
                      <span className="font-semibold text-foreground">{stock.symbol}</span>{" "}
                      <span className="text-muted">{stock.name}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
