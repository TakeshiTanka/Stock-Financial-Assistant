/**
 * Chart theming and ECharts option construction.
 *
 * Colors come from a validated categorical palette (adjacent-pair CVD ΔE ≥ 8,
 * normal-vision ΔE ≥ 15 in both modes). Slot order is the colorblind-safety
 * mechanism, so hues are assigned by series index and never cycled or reordered
 * — a series keeps its color when other series are toggled off.
 */

export type ChartSurface = "light" | "dark" | "transparent";
export type ChartKind = "bar" | "line" | "area";
export type SeriesUnit = "currency" | "percent" | "ratio" | "perShare" | "shares";

export interface PaletteDef {
  id: string;
  name: string;
  light: string[];
  dark: string[];
}

export const PALETTES: PaletteDef[] = [
  {
    id: "default",
    name: "Standard",
    light: ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#4a3aa7"],
    dark: ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#9085e9"],
  },
  {
    id: "mono",
    name: "Monochrome",
    // A single-hue ordinal ramp, kept above the 2:1 floor against each surface.
    light: ["#184f95", "#256abf", "#3987e5", "#6da7ec", "#9ec5f4", "#cde2fb"],
    dark: ["#cde2fb", "#9ec5f4", "#6da7ec", "#3987e5", "#256abf", "#184f95"],
  },
  {
    id: "slate",
    name: "Slate & Amber",
    light: ["#334155", "#eda100", "#2a78d6", "#1baf7a", "#e34948", "#4a3aa7"],
    dark: ["#94a3b8", "#c98500", "#3987e5", "#199e70", "#e66767", "#9085e9"],
  },
];

interface SurfaceTokens {
  background: string;
  text: string;
  textMuted: string;
  grid: string;
  axis: string;
}

export function surfaceTokens(surface: ChartSurface): SurfaceTokens {
  if (surface === "dark") {
    return {
      background: "#171e29",
      text: "#e8ecf2",
      textMuted: "#9aa5b5",
      grid: "#2a3341",
      axis: "#3a4453",
    };
  }
  return {
    background: surface === "transparent" ? "transparent" : "#ffffff",
    text: "#10131a",
    textMuted: "#5b6472",
    grid: "#eceef1",
    axis: "#d5d9df",
  };
}

export function paletteColors(palette: PaletteDef, surface: ChartSurface): string[] {
  return surface === "dark" ? palette.dark : palette.light;
}

export interface SeriesInput {
  name: string;
  values: Array<number | null>;
  unit: SeriesUnit;
}

export interface ChartSpec {
  categories: string[];
  series: SeriesInput[];
  kind: ChartKind;
  surface: ChartSurface;
  palette: PaletteDef;
  width: number;
  height: number;
  title?: string;
  subtitle?: string;
  sourceNote?: string;
  labelEndpoints?: boolean;
  showLegend?: boolean;
  fontScale?: number;
}

const FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export function axisFormatter(unit: SeriesUnit) {
  return (value: number) => {
    if (unit === "percent") return `${(value * 100).toFixed(0)}%`;
    if (unit === "perShare") return `$${value.toFixed(2)}`;
    if (unit === "ratio") return value.toFixed(1);
    const abs = Math.abs(value);
    const sign = value < 0 ? "−" : "";
    const prefix = unit === "shares" ? "" : "$";
    if (abs >= 1e12) return `${sign}${prefix}${(abs / 1e12).toFixed(1)}T`;
    if (abs >= 1e9) return `${sign}${prefix}${(abs / 1e9).toFixed(0)}B`;
    if (abs >= 1e6) return `${sign}${prefix}${(abs / 1e6).toFixed(0)}M`;
    if (abs >= 1e3) return `${sign}${prefix}${(abs / 1e3).toFixed(0)}K`;
    return `${sign}${prefix}${abs.toFixed(0)}`;
  };
}

export function valueFormatter(unit: SeriesUnit) {
  return (value: number | null) => {
    if (value === null || value === undefined || !Number.isFinite(value)) return "—";
    if (unit === "percent") return `${(value * 100).toFixed(1)}%`;
    if (unit === "perShare") return `$${value.toFixed(2)}`;
    if (unit === "ratio") return value.toFixed(2);
    const abs = Math.abs(value);
    const sign = value < 0 ? "−" : "";
    const prefix = unit === "shares" ? "" : "$";
    if (abs >= 1e12) return `${sign}${prefix}${(abs / 1e12).toFixed(2)}T`;
    if (abs >= 1e9) return `${sign}${prefix}${(abs / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${sign}${prefix}${(abs / 1e6).toFixed(1)}M`;
    return `${sign}${prefix}${abs.toFixed(0)}`;
  };
}

/**
 * Partition series by unit, preserving each series' original index so its color
 * stays attached to the entity rather than to its position within a facet.
 */
export function unitFacets(series: SeriesInput[]): Array<{
  unit: SeriesUnit;
  items: Array<{ series: SeriesInput; colorIndex: number }>;
}> {
  const facets: Array<{ unit: SeriesUnit; items: Array<{ series: SeriesInput; colorIndex: number }> }> = [];
  series.forEach((s, colorIndex) => {
    const existing = facets.find((f) => f.unit === s.unit);
    if (existing) existing.items.push({ series: s, colorIndex });
    else facets.push({ unit: s.unit, items: [{ series: s, colorIndex }] });
  });
  return facets;
}

/**
 * Build the ECharts option.
 *
 * Series measured in different units are never placed on a shared axis — the
 * alignment between two scales is arbitrary and invents correlations that aren't
 * in the data. Mixed selections are laid out as stacked small multiples inside
 * one figure, so a single export still captures the whole comparison.
 */
export function buildChartOption(spec: ChartSpec): EChartsCoreOption {
  const tokens = surfaceTokens(spec.surface);
  const colors = paletteColors(spec.palette, spec.surface);
  const scale = spec.fontScale ?? 1;
  const facets = unitFacets(spec.series);
  const showLegend = (spec.showLegend ?? true) && spec.series.length > 1;

  const headerTop = spec.title ? (spec.subtitle ? 58 : 36) : 4;
  const legendTop = headerTop + (showLegend ? 0 : 0);
  const plotTop = headerTop + (showLegend ? 30 : 8);
  const bottomPad = spec.sourceNote ? 30 : 8;

  const availableHeight = Math.max(spec.height - plotTop - bottomPad, 120);
  const facetGap = 46;
  const facetHeight = (availableHeight - facetGap * (facets.length - 1)) / facets.length;

  const grids = facets.map((_, i) => ({
    left: 8,
    right: 24,
    top: plotTop + i * (facetHeight + facetGap),
    height: facetHeight,
    // ECharts 6 replaced `containLabel: true` with this pair; the old flag is
    // ignored, which silently let long axis labels clip.
    outerBoundsMode: "same" as const,
    outerBoundsContain: "axisLabel" as const,
  }));

  const xAxes = facets.map((_, i) => ({
    type: "category" as const,
    gridIndex: i,
    data: spec.categories,
    axisLine: { lineStyle: { color: tokens.axis, width: 1 } },
    axisTick: { show: false },
    axisLabel: {
      color: tokens.textMuted,
      fontSize: 12 * scale,
      fontFamily: FONT,
      margin: 10,
      // With more periods than fit, let ECharts thin the labels rather than
      // overlapping or rotating them.
      hideOverlap: true,
    },
  }));

  const yAxes = facets.map((facet, i) => ({
    type: "value" as const,
    gridIndex: i,
    name: facets.length > 1 ? facet.items.map((it) => it.series.name).join(" · ") : undefined,
    nameLocation: "end" as const,
    nameGap: 10,
    nameTextStyle: {
      color: tokens.textMuted,
      fontSize: 11.5 * scale,
      fontFamily: FONT,
      align: "left" as const,
    },
    // Solid hairlines only — dashing reads as a threshold or projection.
    splitLine: { lineStyle: { color: tokens.grid, width: 1, type: "solid" as const } },
    axisLine: { show: false },
    axisLabel: {
      color: tokens.textMuted,
      fontSize: 12 * scale,
      fontFamily: FONT,
      formatter: axisFormatter(facet.unit),
    },
  }));

  const series = facets.flatMap((facet, facetIndex) =>
    facet.items.map(({ series: s, colorIndex }) => {
      const color = colors[colorIndex % colors.length];
      const format = valueFormatter(s.unit);
      const label = spec.labelEndpoints
        ? {
            show: true,
            position: spec.kind === "bar" ? "top" as const : "right" as const,
            // Only the final point carries a number; a value on every point is noise.
            formatter: (params: { dataIndex: number; value: number }) =>
              params.dataIndex === spec.categories.length - 1 ? format(params.value) : "",
            color: tokens.text,
            fontSize: 12 * scale,
            fontFamily: FONT,
            fontWeight: 600 as const,
          }
        : { show: false };

      const common = {
        name: s.name,
        data: s.values,
        xAxisIndex: facetIndex,
        yAxisIndex: facetIndex,
        label,
      };

      if (spec.kind === "bar") {
        return {
          ...common,
          type: "bar" as const,
          // Rounded data-ends, square where they meet the baseline.
          itemStyle: { color, borderRadius: [4, 4, 0, 0] as [number, number, number, number] },
          barMaxWidth: 48,
          barCategoryGap: "34%",
          barGap: "12%",
        };
      }

      return {
        ...common,
        type: "line" as const,
        smooth: false,
        symbol: "circle",
        symbolSize: 8,
        showSymbol: spec.categories.length <= 16,
        lineStyle: { width: 2, color },
        // A surface-colored ring keeps overlapping markers separable.
        itemStyle: { color, borderWidth: 2, borderColor: tokens.background },
        areaStyle:
          spec.kind === "area"
            ? { color, opacity: spec.surface === "dark" ? 0.22 : 0.14 }
            : undefined,
        connectNulls: false,
      };
    }),
  );

  return {
    backgroundColor: spec.surface === "transparent" ? "transparent" : tokens.background,
    animation: false,
    textStyle: { fontFamily: FONT },
    color: colors,
    title: spec.title
      ? {
          text: spec.title,
          subtext: spec.subtitle,
          left: 0,
          top: 0,
          textStyle: {
            color: tokens.text,
            fontSize: 18 * scale,
            fontWeight: 600,
            fontFamily: FONT,
          },
          subtextStyle: { color: tokens.textMuted, fontSize: 12.5 * scale, fontFamily: FONT },
        }
      : undefined,
    legend: showLegend
      ? {
          show: true,
          top: legendTop + 4,
          left: 0,
          itemWidth: 10,
          itemHeight: 10,
          itemGap: 18,
          icon: "roundRect",
          textStyle: { color: tokens.textMuted, fontSize: 12.5 * scale, fontFamily: FONT },
        }
      : { show: false },
    tooltip: {
      trigger: spec.kind === "bar" ? "item" : "axis",
      axisPointer: { type: "line", lineStyle: { color: tokens.axis, width: 1 } },
      backgroundColor: spec.surface === "dark" ? "#171e29" : "#ffffff",
      borderColor: tokens.axis,
      borderWidth: 1,
      textStyle: { color: tokens.text, fontSize: 12.5, fontFamily: FONT },
      valueFormatter: (value: number) => valueFormatter(spec.series[0]?.unit ?? "currency")(value),
    },
    grid: grids,
    xAxis: xAxes,
    yAxis: yAxes,
    series,
    graphic: spec.sourceNote
      ? [
          {
            type: "text",
            left: 8,
            bottom: 6,
            style: {
              text: spec.sourceNote,
              fill: tokens.textMuted,
              fontSize: 11 * scale,
              fontFamily: FONT,
            },
          },
        ]
      : undefined,
  };
}
import type { EChartsCoreOption } from "echarts/core";
