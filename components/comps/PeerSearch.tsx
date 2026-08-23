"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { TickerRecord } from "@/lib/types";

export function PeerSearch({
  excluded,
  disabled,
  onAdd,
}: {
  excluded: readonly string[];
  disabled: boolean;
  onAdd: (ticker: string) => void;
}) {
  const listboxId = useId();
  const container = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TickerRecord[]>([]);
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const [status, setStatus] = useState<"idle" | "loading" | "empty" | "error">("idle");

  const visible = results.filter((result) => !excluded.includes(result.ticker));

  useEffect(() => {
    const term = query.trim();
    if (!term) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setStatus("loading");
      try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(term)}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("search unavailable");
        const data = await response.json() as { results?: TickerRecord[] };
        setResults(data.results ?? []);
        setStatus(data.results?.length ? "idle" : "empty");
        setHighlighted(0);
      } catch {
        if (!controller.signal.aborted) setStatus("error");
      }
    }, 140);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  function add(ticker: string) {
    onAdd(ticker);
    setQuery("");
    setResults([]);
    setOpen(false);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") return setOpen(false);
    if (!open || !visible.length) {
      if (event.key === "Enter" && query.trim()) add(query.trim());
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlighted((index) => (index + 1) % visible.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlighted((index) => (index - 1 + visible.length) % visible.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      add(visible[highlighted].ticker);
    }
  }

  return (
    <div ref={container} className="relative">
      <label htmlFor={`${listboxId}-input`} className="mb-1 block text-[11px] font-semibold uppercase text-ink-faint">
        Add comparable company
      </label>
      <input
        id={`${listboxId}-input`}
        value={query}
        disabled={disabled}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          setStatus("idle");
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        placeholder="Ticker or company"
        role="combobox"
        aria-autocomplete="list"
        aria-controls={listboxId}
        aria-expanded={open && visible.length > 0}
        aria-activedescendant={open && visible.length ? `${listboxId}-${highlighted}` : undefined}
        aria-busy={status === "loading"}
        className="w-full rounded border border-border bg-surface px-2.5 py-2 text-[13px] text-ink outline-none focus:border-accent disabled:opacity-50"
      />
      {open && visible.length > 0 && (
        <ul id={listboxId} role="listbox" className="absolute z-40 mt-1 max-h-64 w-full overflow-auto rounded border border-border bg-raised py-1 shadow-lg">
          {visible.map((result, index) => (
            <li key={`${result.cik}-${result.ticker}`} role="presentation">
              <button
                id={`${listboxId}-${index}`}
                type="button"
                role="option"
                aria-selected={highlighted === index}
                onMouseEnter={() => setHighlighted(index)}
                onClick={() => add(result.ticker)}
                className={`flex w-full gap-2 px-2.5 py-2 text-left text-[12px] ${highlighted === index ? "bg-accent-soft" : ""}`}
              >
                <span className="w-14 shrink-0 font-mono font-semibold">{result.ticker}</span>
                <span className="truncate text-ink-muted">{result.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && query.trim() && (status === "empty" || status === "error") && (
        <p role="status" className="absolute z-40 mt-1 w-full rounded border border-border bg-raised px-2.5 py-2 text-[11px] text-ink-muted shadow-lg">
          {status === "error" ? "Search unavailable. Enter a ticker directly." : "No supported SEC filer matched."}
        </p>
      )}
      <span role="status" aria-live="polite" className="sr-only">
        {status === "loading" ? "Searching companies" : ""}
      </span>
    </div>
  );
}
