export interface SlideFitResult {
  state: "fits" | "overflow";
  usedWidth: number;
  usedHeight: number;
  capacityWidth: number;
  capacityHeight: number;
  overflowWidth: number;
  overflowHeight: number;
}

export interface PresentationSlideReadiness {
  id: string;
  requiredCharts: number;
  readyCharts: number;
  fit: "fits" | "overflow";
}

export interface PresentationReadiness {
  requiredCharts: number;
  readyCharts: number;
  chartsReady: boolean;
  overflowSlides: string[];
  ready: boolean;
}

export function evaluateSlideFit(
  usedWidth: number,
  usedHeight: number,
  capacityWidth: number,
  capacityHeight: number,
): SlideFitResult {
  const width = Math.max(0, usedWidth);
  const height = Math.max(0, usedHeight);
  const availableWidth = Math.max(1, capacityWidth);
  const availableHeight = Math.max(1, capacityHeight);
  const overflowWidth = Math.max(0, width - availableWidth);
  const overflowHeight = Math.max(0, height - availableHeight);
  return {
    state: overflowWidth > 1 || overflowHeight > 1 ? "overflow" : "fits",
    usedWidth: width,
    usedHeight: height,
    capacityWidth: availableWidth,
    capacityHeight: availableHeight,
    overflowWidth,
    overflowHeight,
  };
}

export function evaluatePresentationReadiness(slides: PresentationSlideReadiness[]): PresentationReadiness {
  const requiredCharts = slides.reduce((sum, slide) => sum + Math.max(0, Math.trunc(slide.requiredCharts)), 0);
  const readyCharts = slides.reduce(
    (sum, slide) => sum + Math.max(0, Math.min(Math.trunc(slide.requiredCharts), Math.trunc(slide.readyCharts))),
    0,
  );
  const overflowSlides = slides.filter((slide) => slide.fit === "overflow").map((slide) => slide.id);
  const chartsReady = readyCharts === requiredCharts;
  return {
    requiredCharts,
    readyCharts,
    chartsReady,
    overflowSlides,
    ready: chartsReady && overflowSlides.length === 0,
  };
}
