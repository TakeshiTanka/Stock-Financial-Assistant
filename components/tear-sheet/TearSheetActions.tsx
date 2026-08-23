"use client";

import { useSyncExternalStore } from "react";
import { evaluatePrintReadiness } from "@/lib/tear-sheet-readiness";

function chartSnapshot(): string {
  const charts = [...document.querySelectorAll<HTMLElement>(".tear-sheet-paper [data-echart]")];
  const ready = charts.filter((chart) => chart.dataset.chartReady === "true").length;
  return `${ready}/${charts.length}`;
}

function subscribeToCharts(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["data-chart-ready"],
  });
  document.addEventListener("tear-sheet-chart-ready", onChange);
  return () => {
    observer.disconnect();
    document.removeEventListener("tear-sheet-chart-ready", onChange);
  };
}

export function TearSheetPrintButton() {
  const status = useTearSheetChartStatus();
  const printReady = status.ready;

  return (
    <span className="inline-flex flex-col items-end">
      <button
        type="button"
        onClick={() => {
          if (printReady) window.print();
        }}
        disabled={!printReady}
        aria-describedby="tear-sheet-print-status"
        className="rounded border border-accent bg-accent px-3 py-1.5 text-[12px] font-semibold text-white hover:opacity-90 disabled:cursor-wait disabled:border-border-strong disabled:bg-surface disabled:text-ink-faint"
      >
        {printReady ? "Print / Save PDF" : "Preparing charts"}
      </button>
      <span id="tear-sheet-print-status" className="sr-only" aria-live="polite">
        {printReady
          ? "Tear Sheet and charts are ready to print."
          : `Preparing ${status.requiredCharts} Tear Sheet charts for printing.`}
      </span>
    </span>
  );
}

export function useTearSheetChartStatus() {
  const snapshot = useSyncExternalStore(subscribeToCharts, chartSnapshot, () => "pending");
  const [ready, total] = snapshot === "pending" ? [-1, 0] : snapshot.split("/").map(Number);
  if (ready < 0) return { requiredCharts: total, readyCharts: 0, ready: false };
  return evaluatePrintReadiness(total, ready);
}
