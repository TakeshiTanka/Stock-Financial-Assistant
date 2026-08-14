"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import stocks from "@/app/data/stocks.json";

type Stock = { symbol: string; name: string; exchange: string };

const HISTORY_KEY = "ticker:recent-searches";
const HISTORY_LIMIT = 5;
const RESULTS_LIMIT = 8;

function readHistory(): Stock[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    return raw ? (JSON.parse(raw) as Stock[]) : [];
  } catch {
    return [];
  }
}

function writeHistory(stock: Stock) {
  const existing = readHistory().filter((s) => s.symbol !== stock.symbol);
  const next = [stock, ...existing].slice(0, HISTORY_LIMIT);
  window.localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
}

function searchStocks(query: string): Stock[] {
  const q = query.trim().toUpperCase();
  if (!q) return [];

  const matches: { stock: Stock; score: number }[] = [];
  for (const stock of stocks as Stock[]) {
    const symbol = stock.symbol.toUpperCase();
    const name = stock.name.toUpperCase();
    let score = -1;

    if (symbol === q) score = 0;
    else if (symbol.startsWith(q)) score = 1;
    else if (name.startsWith(q)) score = 2;
    else if (name.split(/[^A-Z0-9]+/).some((word) => word.startsWith(q)))
      score = 3;
    else if (name.includes(q)) score = 4;

    if (score >= 0) matches.push({ stock, score });
    if (matches.length > 400) break;
  }

  matches.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score;
    return a.stock.symbol.localeCompare(b.stock.symbol);
  });

  return matches.slice(0, RESULTS_LIMIT).map((m) => m.stock);
}

export default function StockSearch({ onSelect }: { onSelect: (stock: Stock) => void }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [history, setHistory] = useState<Stock[]>([]);
  const [highlighted, setHighlighted] = useState(0);

  useEffect(() => {
    setHistory(readHistory());
  }, []);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const results = useMemo(() => searchStocks(query), [query]);
  const showingHistory = query.trim().length === 0;
  const options = showingHistory ? history : results;

  useEffect(() => {
    setHighlighted(0);
  }, [query, isOpen]);

  function selectStock(stock: Stock) {
    writeHistory(stock);
    setHistory(readHistory());
    setQuery("");
    setIsOpen(false);
    onSelect(stock);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (!isOpen && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      setIsOpen(true);
      return;
    }
    if (!options.length) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlighted((prev) => (prev + 1) % options.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlighted((prev) => (prev - 1 + options.length) % options.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const chosen = options[highlighted];
      if (chosen) selectStock(chosen);
    } else if (event.key === "Escape") {
      setIsOpen(false);
    }
  }

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="flex items-end gap-4">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder="Type your answer here..."
          className="w-full border-b-2 border-foreground/40 bg-transparent pb-3 text-2xl text-foreground outline-none placeholder:text-muted/70 focus:border-accent"
          role="combobox"
          aria-expanded={isOpen}
          aria-controls="stock-search-listbox"
          autoComplete="off"
        />
        <button
          onClick={() => options[0] && selectStock(options[0])}
          className="mb-1 shrink-0 rounded-lg bg-accent px-6 py-3 text-lg font-bold text-white shadow-sm transition hover:bg-accent-hover"
        >
          OK
        </button>
      </div>

      {isOpen && options.length > 0 && (
        <ul
          id="stock-search-listbox"
          role="listbox"
          className="absolute z-10 mt-3 w-full overflow-hidden rounded-xl border border-border bg-surface shadow-lg shadow-black/10"
        >
          {showingHistory && (
            <li className="border-b border-border px-5 py-2 text-xs font-medium uppercase tracking-[0.14em] text-muted">
              Recent searches
            </li>
          )}
          {options.map((stock, index) => (
            <li key={stock.symbol} role="option" aria-selected={index === highlighted}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => selectStock(stock)}
                onMouseEnter={() => setHighlighted(index)}
                className={`flex w-full items-center justify-between px-5 py-3 text-left transition ${
                  index === highlighted ? "bg-surface-muted" : ""
                }`}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="font-semibold text-foreground">
                    {stock.symbol}
                  </span>
                  <span className="truncate text-sm text-muted">
                    {stock.name}
                  </span>
                </span>
                <span className="ml-3 shrink-0 text-xs uppercase tracking-wide text-muted/70">
                  {stock.exchange}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {isOpen && !showingHistory && query.trim() && options.length === 0 && (
        <div className="absolute z-10 mt-3 w-full rounded-xl border border-border bg-surface px-5 py-4 text-sm text-muted shadow-lg shadow-black/10">
          No tickers match &ldquo;{query}&rdquo;
        </div>
      )}
    </div>
  );
}
