"use client";

import { BarChart, LineChart } from "echarts/charts";
import {
  GraphicComponent,
  GridComponent,
  LegendComponent,
  TitleComponent,
  TooltipComponent,
} from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer, SVGRenderer } from "echarts/renderers";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

// Registering only what's used keeps the client bundle far smaller than the
// full echarts build.
echarts.use([
  BarChart,
  LineChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  TitleComponent,
  GraphicComponent,
  CanvasRenderer,
  SVGRenderer,
]);

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface ChartHandle {
  /** PNG data URL at the given device-pixel ratio — 3 is crisp on projectors. */
  toPng: (pixelRatio?: number) => string | null;
  /** Vector SVG markup, rendered off-screen so the on-screen canvas is untouched. */
  toSvg: () => string | null;
}

export const EChart = forwardRef<
  ChartHandle,
  { option: Record<string, any>; className?: string; style?: React.CSSProperties }
>(function EChart({ option, className, style }, ref) {
    const containerRef = useRef<HTMLDivElement>(null);
    const chartRef = useRef<echarts.ECharts | null>(null);
    const optionRef = useRef(option);
    optionRef.current = option;

    useEffect(() => {
      if (!containerRef.current) return;
      const chart = echarts.init(containerRef.current, null, { renderer: "canvas" });
      chartRef.current = chart;

      // ResizeObserver rather than a window listener: the chart also has to
      // respond when a side panel opens and changes its container width.
      //
      // Dimensions are passed explicitly from the observed rect. ECharts
      // otherwise keeps whatever size it measured at init — which, for a chart
      // mounted before the grid has laid out, is far narrower than the final
      // container, and nothing later corrects it.
      const observer = new ResizeObserver((entries) => {
        const { width, height } = entries[0].contentRect;
        if (width > 0 && height > 0) chart.resize({ width, height });
      });
      observer.observe(containerRef.current);

      return () => {
        observer.disconnect();
        chart.dispose();
        chartRef.current = null;
      };
    }, []);

    useEffect(() => {
      // `true` replaces the option outright, so removing a series or switching
      // chart type can't leave remnants of the previous render behind.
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
        if (!source) return null;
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

    return <div ref={containerRef} className={className} style={style} />;
});
