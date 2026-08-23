"use client";

import type { ECharts, EChartsCoreOption } from "echarts/core";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

type EChartsRuntime = typeof import("echarts/core");

let runtimePromise: Promise<EChartsRuntime> | null = null;

function loadECharts(): Promise<EChartsRuntime> {
  runtimePromise ??= import("./echarts-runtime").then(({ echarts }) => echarts);
  return runtimePromise;
}

export interface ChartHandle {
  /** PNG data URL at the given device-pixel ratio — 3 is crisp on projectors. */
  toPng: (pixelRatio?: number) => string | null;
  /** Vector SVG markup, rendered off-screen so the on-screen canvas is untouched. */
  toSvg: () => string | null;
}

export const EChart = forwardRef<
  ChartHandle,
  {
    option: EChartsCoreOption;
    className?: string;
    style?: React.CSSProperties;
    renderer?: "canvas" | "svg";
    ariaLabel?: string;
  }
>(function EChart({ option, className, style, renderer = "canvas", ariaLabel }, ref) {
    const containerRef = useRef<HTMLDivElement>(null);
    const chartRef = useRef<ECharts | null>(null);
    const runtimeRef = useRef<EChartsRuntime | null>(null);
    const optionRef = useRef(option);
    optionRef.current = option;

    useEffect(() => {
      if (!containerRef.current) return;
      const container = containerRef.current;
      container.dataset.chartReady = "false";
      let cancelled = false;
      let chart: ECharts | null = null;
      let observer: ResizeObserver | null = null;
      let markReady: (() => void) | null = null;

      void loadECharts().then((echarts) => {
        if (cancelled || !containerRef.current) return;
        runtimeRef.current = echarts;
        chart = echarts.init(containerRef.current, null, { renderer });
        chartRef.current = chart;

        markReady = () => {
          container.dataset.chartReady = "true";
          container.dispatchEvent(new CustomEvent("research-chart-ready", { bubbles: true }));
          container.dispatchEvent(new CustomEvent("tear-sheet-chart-ready", { bubbles: true }));
        };
        chart.on("finished", markReady);

        // ResizeObserver rather than a window listener: the chart also has to
        // respond when a side panel opens and changes its container width.
        observer = new ResizeObserver((entries) => {
          const { width, height } = entries[0].contentRect;
          if (width > 0 && height > 0) chart?.resize({ width, height });
        });
        observer.observe(containerRef.current);

        // The option effect may run before the deferred runtime is available.
        chart.setOption(optionRef.current, true);
      });

      return () => {
        cancelled = true;
        if (chart && markReady) chart.off("finished", markReady);
        observer?.disconnect();
        chart?.dispose();
        chartRef.current = null;
      };
    }, [renderer]);

    useEffect(() => {
      // `true` replaces the option outright, so removing a series or switching
      // chart type can't leave remnants of the previous render behind.
      if (containerRef.current) containerRef.current.dataset.chartReady = "false";
      chartRef.current?.setOption(option, true);
    }, [option]);

    useImperativeHandle(ref, () => ({
      toPng: (pixelRatio = 3) => {
        const chart = chartRef.current;
        if (!chart) return null;
        return chart.getDataURL({
          type: "png",
          pixelRatio,
          backgroundColor: optionRef.current.backgroundColor || "transparent",
        });
      },
      toSvg: () => {
        const source = containerRef.current;
        const echarts = runtimeRef.current;
        if (!source || !echarts) return null;
        // The live chart renders to canvas; vector output needs a second,
        // off-screen instance using the SVG renderer at the same dimensions.
        const holder = document.createElement("div");
        holder.style.cssText = `position:absolute;left:-10000px;width:${source.clientWidth}px;height:${source.clientHeight}px`;
        document.body.appendChild(holder);
        try {
          const offscreen = echarts.init(holder, null, { renderer: "svg" });
          offscreen.setOption({ ...optionRef.current, animation: false }, true);
          const svg = offscreen.renderToSVGString();
          offscreen.dispose();
          return svg;
        } finally {
          holder.remove();
        }
      },
    }));

    return (
      <div
        ref={containerRef}
        className={className}
        style={style}
        role={ariaLabel ? "img" : undefined}
        aria-label={ariaLabel}
        data-echart="true"
      />
    );
});
