"use client";

import { useEffect, useRef, useState } from "react";
import { ProvenanceBody } from "@/components/provenance/ProvenanceDetail";
import type { CalculationLineage, ProvenanceEntry } from "@/lib/provenance";

interface OpenCell {
  /** Screen position of the cell, so the panel can be placed against it. */
  top: number;
  left: number;
  width: number;
  label: string;
  detail: { entry?: ProvenanceEntry; lineage?: CalculationLineage } | null;
  failed: boolean;
}

/**
 * The single client component behind every provenance cell on a page.
 *
 * Clicks are caught on the wrapper and attributed to a cell by walking up to
 * its row and table, so no cell needs a handler, props, or a hydration root of
 * its own. Adding a table to a page costs nothing on the client.
 *
 * Keyboard access is applied here after mount rather than serialized: marking
 * several hundred cells focusable in the payload would give back much of what
 * this component exists to save.
 */
export function ProvenanceSurface({
  ticker,
  children,
}: {
  ticker: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState<OpenCell | null>(null);
  const scope = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // Records already fetched, keyed by query. A reopened cell is instant and a
  // second page visit to the same cell costs nothing.
  const cache = useRef(new Map<string, { entry?: ProvenanceEntry; lineage?: CalculationLineage }>());

  useEffect(() => {
    const root = scope.current;
    if (!root) return;
    for (const cell of root.querySelectorAll<HTMLElement>("td.pv-cell")) {
      cell.tabIndex = 0;
      cell.setAttribute("role", "button");
      cell.setAttribute("aria-label", `${cell.textContent?.trim() ?? ""} — show source`);
    }
  });

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!panel.current?.contains(e.target as Node)) setOpen(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function openCell(cell: HTMLTableCellElement) {
    const row = cell.closest("tr");
    const table = cell.closest("table");
    const key = row?.getAttribute("data-pv-row");
    const kind = table?.getAttribute("data-pv-kind");
    const periods = table?.getAttribute("data-pv-periods")?.split(",") ?? [];

    // The first column is the row label, so value columns start at index 1.
    const period = periods[cell.cellIndex - 1];
    if (!key || !kind || !period) return;

    const rect = cell.getBoundingClientRect();
    const label = row?.querySelector("td,th")?.textContent?.trim() ?? "";
    const params = new URLSearchParams({ ticker, period, [kind]: key });
    const cacheKey = params.toString();

    const cached = cache.current.get(cacheKey);
    setOpen({
      top: rect.bottom + window.scrollY,
      left: rect.right + window.scrollX,
      width: rect.width,
      label,
      detail: cached ?? null,
      failed: false,
    });
    if (cached) return;

    try {
      const res = await fetch(`/api/provenance?${params}`);
      if (!res.ok) throw new Error(String(res.status));
      const detail = await res.json();
      cache.current.set(cacheKey, detail);
      setOpen((current) => (current ? { ...current, detail } : current));
    } catch {
      setOpen((current) => (current ? { ...current, failed: true } : current));
    }
  }

  const handle = (target: EventTarget | null) => {
    const cell = (target as HTMLElement | null)?.closest?.("td.pv-cell");
    if (cell) void openCell(cell as HTMLTableCellElement);
  };

  return (
    <div
      ref={scope}
      onClick={(e) => handle(e.target)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          const cell = (e.target as HTMLElement).closest("td.pv-cell");
          if (cell) {
            e.preventDefault();
            handle(e.target);
          }
        }
      }}
    >
      {children}

      {open && (
        <div
          ref={panel}
          role="dialog"
          aria-label={`Source for ${open.label}`}
          className="absolute z-50 w-[330px] -translate-x-full rounded-lg border border-border bg-raised p-3 text-left shadow-lg"
          style={{ top: open.top + 4, left: open.left }}
        >
          {open.failed ? (
            <p className="text-[12px] text-ink-muted">Could not load the source record.</p>
          ) : !open.detail ? (
            <p className="text-[12px] text-ink-muted">Loading source…</p>
          ) : (
            <ProvenanceBody detail={open.detail} />
          )}
        </div>
      )}
    </div>
  );
}
