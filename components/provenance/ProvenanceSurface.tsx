"use client";

import { useEffect, useRef, useState } from "react";
import { ProvenanceBody } from "@/components/provenance/ProvenanceDetail";
import type { CalculationLineage, ProvenanceEntry } from "@/lib/provenance";

interface OpenCell {
  /** Document position of the cell, so the panel can be placed against it. */
  top: number;
  left: number;
  label: string;
  detail: { entry?: ProvenanceEntry; lineage?: CalculationLineage } | null;
  failed: boolean;
}

/**
 * The single client component behind every provenance cell on a page.
 *
 * It renders no children and wraps nothing. Listening on the document rather
 * than on a wrapper is what makes that possible, and it matters for two
 * reasons.
 *
 * The first is payload: a client component that wrapped the tables would put
 * the entire server-rendered table subtree through the client boundary in the
 * RSC payload. Listening from outside leaves the tables as plain server output.
 *
 * The second is correctness, and it was found the hard way. Inside a streaming
 * Suspense boundary — which any `loading.tsx` introduces — Next delivers table
 * content as out-of-order template fragments patched in by a script. A client
 * component wrapping that subtree never hydrated on a full page load, so every
 * cell on Financials and Ratios silently stopped opening while continuing to
 * work on client-side navigation. Document-level delegation does not depend on
 * that subtree hydrating at all.
 *
 * Cells are identified by position: the row states which line item or metric it
 * is, the table states which period each column is.
 */
export function ProvenanceSurface({ ticker }: { ticker: string }) {
  const [open, setOpen] = useState<OpenCell | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  // Records already fetched, keyed by query, so reopening a cell is instant.
  const cache = useRef(new Map<string, { entry?: ProvenanceEntry; lineage?: CalculationLineage }>());

  useEffect(() => {
    async function openCell(cell: HTMLTableCellElement) {
      const row = cell.closest("tr");
      const table = cell.closest("table");
      const key = cell.getAttribute("data-pv-row") ?? row?.getAttribute("data-pv-row");
      const kind = cell.getAttribute("data-pv-kind") ?? row?.getAttribute("data-pv-kind") ?? table?.getAttribute("data-pv-kind");
      const periods = table?.getAttribute("data-pv-periods")?.split(",") ?? [];

      // The first column is the row label, so value columns start at index 1.
      const period = cell.getAttribute("data-pv-period") ?? periods[cell.cellIndex - 1];
      const cellTicker = cell.getAttribute("data-pv-ticker") ?? ticker;
      if (!key || !kind || !period) return;

      const rect = cell.getBoundingClientRect();
      const label = row?.querySelector("td,th")?.textContent?.trim() ?? "";
      const params = new URLSearchParams({ ticker: cellTicker, period, [kind]: key });
      const cacheKey = params.toString();
      const cached = cache.current.get(cacheKey);

      setOpen({
        top: rect.bottom + window.scrollY + 4,
        left: rect.right + window.scrollX,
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

    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (panel.current?.contains(target)) return;

      const cell = target?.closest?.("td.pv-cell") as HTMLTableCellElement | null;
      if (cell) void openCell(cell);
      else setOpen(null);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(null);
        return;
      }
      if (event.key !== "Enter" && event.key !== " ") return;
      const cell = (event.target as HTMLElement | null)?.closest?.(
        "td.pv-cell",
      ) as HTMLTableCellElement | null;
      if (cell) {
        event.preventDefault();
        void openCell(cell);
      }
    };

    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [ticker]);

  // Keyboard access is applied after mount rather than serialized: marking
  // several hundred cells focusable in the payload would give back much of what
  // this component exists to save. Re-run on every render so cells that arrive
  // late from a streamed response are covered too.
  useEffect(() => {
    for (const cell of document.querySelectorAll<HTMLElement>("td.pv-cell:not([role])")) {
      cell.tabIndex = 0;
      cell.setAttribute("role", "button");
      cell.setAttribute("aria-label", `${cell.textContent?.trim() ?? ""} — show source`);
    }
  });

  if (!open) return null;

  return (
    <div
      ref={panel}
      role="dialog"
      aria-label={`Source for ${open.label}`}
      className="absolute z-50 w-[330px] -translate-x-full rounded-lg border border-border bg-raised p-3 text-left shadow-lg"
      style={{ top: open.top, left: open.left }}
    >
      {open.failed ? (
        <p className="text-[12px] text-ink-muted">Could not load the source record.</p>
      ) : !open.detail ? (
        <p className="text-[12px] text-ink-muted">Loading source…</p>
      ) : (
        <ProvenanceBody detail={open.detail} />
      )}
    </div>
  );
}
