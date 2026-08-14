"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { TickerRecord } from "@/lib/types";

export function SearchBox({ autoFocus = false, large = false }: { autoFocus?: boolean; large?: boolean }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TickerRecord[]>([]);
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  // Derived rather than cleared in the effect: an empty query has no results by
  // definition, so there's no state to reset.
  const visible = query.trim() ? results : [];

  useEffect(() => {
    const term = query.trim();
    if (!term) return;

    // Debounce so a fast typist doesn't fire a request per keystroke, and abort
    // in-flight requests so a slow earlier response can't overwrite a newer one.
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(term)}`, {
          signal: controller.signal,
        });
        const data = await res.json();
        setResults(data.results ?? []);
        setHighlighted(0);
      } catch {
        // Aborted or offline — leave the previous results in place.
      }
    }, 140);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  useEffect(() => {
    function onClickOutside(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  function go(ticker: string) {
    setOpen(false);
    setQuery("");
    router.push(`/company/${ticker}`);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (!open || !visible.length) {
      if (event.key === "Enter" && query.trim()) go(query.trim().toUpperCase());
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlighted((i) => (i + 1) % visible.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlighted((i) => (i - 1 + visible.length) % visible.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      go(visible[highlighted].ticker);
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <input
        autoFocus={autoFocus}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        placeholder="Search ticker or company…"
        aria-label="Search for a company by ticker or name"
        className={`w-full rounded-md border border-border bg-surface text-ink placeholder:text-ink-faint outline-none transition-colors focus:border-accent ${
          large ? "px-4 py-3 text-[15px]" : "px-3 py-1.5 text-[13px]"
        }`}
      />

      {open && visible.length > 0 && (
        <ul className="absolute left-0 right-0 top-full z-50 mt-1 max-h-80 overflow-auto rounded-md border border-border bg-raised py-1 shadow-lg">
          {visible.map((r, i) => (
            <li key={r.cik + r.ticker}>
              <button
                type="button"
                onMouseEnter={() => setHighlighted(i)}
                onClick={() => go(r.ticker)}
                className={`flex w-full items-baseline gap-3 px-3 py-2 text-left ${
                  i === highlighted ? "bg-accent-soft" : ""
                }`}
              >
                <span className="w-16 shrink-0 font-mono text-[13px] font-semibold">{r.ticker}</span>
                <span className="truncate text-[13px] text-ink-muted">{r.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
