"use client";

import { useSyncExternalStore } from "react";
import { evaluatePresentationReadiness } from "@/lib/presentation-readiness";

function presentationSnapshot(): string {
  const slides = [...document.querySelectorAll<HTMLElement>(
    ".presentation-deck [data-presentation-slide][data-enabled='true']",
  )];
  return JSON.stringify(slides.map((slide) => {
    const charts = [...slide.querySelectorAll<HTMLElement>("[data-echart]")];
    return {
      id: slide.dataset.slideId ?? "unknown",
      requiredCharts: charts.length,
      readyCharts: charts.filter((chart) => chart.dataset.chartReady === "true").length,
      fit: slide.dataset.slideFit === "overflow" ? "overflow" : "fits",
    };
  }));
}

function subscribeToPresentation(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["data-chart-ready", "data-slide-fit", "data-enabled"],
  });
  document.addEventListener("research-chart-ready", onChange);
  return () => {
    observer.disconnect();
    document.removeEventListener("research-chart-ready", onChange);
  };
}

export function usePresentationReadiness() {
  const snapshot = useSyncExternalStore(subscribeToPresentation, presentationSnapshot, () => "[]");
  try {
    return evaluatePresentationReadiness(JSON.parse(snapshot));
  } catch {
    return evaluatePresentationReadiness([]);
  }
}

export function PresentationPrintButton({ overflow = false }: { overflow?: boolean }) {
  const status = usePresentationReadiness();
  const ready = status.chartsReady && !overflow && status.overflowSlides.length === 0;
  const label = overflow || status.overflowSlides.length
    ? "Resolve Slide Overflow"
    : status.chartsReady ? "Print / Save PDF" : "Preparing Charts";

  return (
    <span className="presentation-print-control">
      <button
        type="button"
        onClick={() => {
          if (ready) window.print();
        }}
        disabled={!ready}
        aria-describedby="presentation-print-status"
        className="presentation-primary-action"
      >
        {label}
      </button>
      <span id="presentation-print-status" className="sr-only" aria-live="polite">
        {ready
          ? "Presentation and all charts are ready to print."
          : overflow || status.overflowSlides.length
            ? "Printing is disabled because one or more slides exceed the presentation canvas."
            : `${status.readyCharts} of ${status.requiredCharts} presentation charts are ready.`}
      </span>
    </span>
  );
}
