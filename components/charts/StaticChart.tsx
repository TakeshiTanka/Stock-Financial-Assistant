"use client";

import { useMemo } from "react";
import { EChart } from "@/components/charts/EChart";
import {
  PALETTES,
  buildChartOption,
  type ChartKind,
  type SeriesInput,
} from "@/lib/chart-theme";

/**
 * A fixed, non-editable chart for dashboard use. Follows the app's color scheme
 * rather than the studio's presentation surfaces — this one is for reading on
 * screen, not for exporting into a deck.
 */
export function StaticChart({
  categories,
  series,
  kind = "bar",
  height = 260,
  title,
  labelEndpoints = false,
  renderer = "canvas",
  ariaLabel,
}: {
  categories: string[];
  series: SeriesInput[];
  kind?: ChartKind;
  height?: number;
  title?: string;
  labelEndpoints?: boolean;
  renderer?: "canvas" | "svg";
  ariaLabel?: string;
}) {
  const option = useMemo(
    () =>
      buildChartOption({
        categories,
        series,
        kind,
        surface: "transparent",
        palette: PALETTES[0],
        width: 800,
        height,
        title,
        labelEndpoints,
        fontScale: 0.95,
      }),
    [categories, series, kind, height, title, labelEndpoints],
  );

  // The height must reach the DOM: ECharts sizes itself from the container, and
  // an unsized div renders nothing.
  return (
    <EChart
      option={option}
      className="w-full"
      style={{ height }}
      renderer={renderer}
      ariaLabel={ariaLabel ?? title ?? `${series.map((item) => item.name).join(", ")} chart`}
    />
  );
}
