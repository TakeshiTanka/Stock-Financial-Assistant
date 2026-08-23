export interface PrintReadiness {
  requiredCharts: number;
  readyCharts: number;
  ready: boolean;
}

export interface PageFitResult {
  state: "fits" | "overflow";
  usedHeight: number;
  capacity: number;
  overflowBy: number;
}

export function evaluatePrintReadiness(requiredCharts: number, readyCharts: number): PrintReadiness {
  const required = Math.max(0, Math.trunc(requiredCharts));
  const ready = Math.max(0, Math.min(required, Math.trunc(readyCharts)));
  return { requiredCharts: required, readyCharts: ready, ready: ready === required };
}

export function evaluatePageFit(usedHeight: number, capacity: number): PageFitResult {
  const used = Math.max(0, usedHeight);
  const available = Math.max(1, capacity);
  const overflowBy = Math.max(0, used - available);
  return {
    state: overflowBy > 1 ? "overflow" : "fits",
    usedHeight: used,
    capacity: available,
    overflowBy,
  };
}
