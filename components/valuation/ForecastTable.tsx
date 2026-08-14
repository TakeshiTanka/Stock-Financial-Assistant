"use client";

import { formatCurrency, formatPercent } from "@/lib/format";
import type { ForecastYear, HistoricalYear } from "@/lib/valuation/types";

/**
 * The model itself: reported years on the left, projected years on the right,
 * separated by a visible boundary so an actual is never mistaken for a forecast.
 */
export function ForecastTable({
  history,
  forecast,
}: {
  history: HistoricalYear[];
  forecast: ForecastYear[];
}) {
  const rows: Array<{
    label: string;
    historical: (year: HistoricalYear) => string;
    projected: (year: ForecastYear) => string;
    emphasis?: boolean;
    indent?: boolean;
  }> = [
    {
      label: "Revenue",
      historical: (y) => formatCurrency(y.revenue),
      projected: (y) => formatCurrency(y.revenue),
      emphasis: true,
    },
    {
      label: "Revenue growth",
      historical: (y) => formatPercent(y.revenueGrowth),
      projected: (y) => formatPercent(y.revenueGrowth),
      indent: true,
    },
    {
      label: "EBIT",
      historical: (y) => formatCurrency(y.ebit),
      projected: (y) => formatCurrency(y.ebit),
      emphasis: true,
    },
    {
      label: "Operating margin",
      historical: (y) => formatPercent(y.operatingMargin),
      projected: (y) => formatPercent(y.operatingMargin),
      indent: true,
    },
    {
      label: "Less: taxes",
      historical: (y) =>
        y.ebit !== null && y.taxRate !== null && y.ebit > 0
          ? formatCurrency(y.ebit * y.taxRate)
          : "—",
      projected: (y) => formatCurrency(y.taxes),
      indent: true,
    },
    {
      label: "NOPAT",
      historical: (y) =>
        y.ebit !== null && y.taxRate !== null
          ? formatCurrency(y.ebit - (y.ebit > 0 ? y.ebit * y.taxRate : 0))
          : "—",
      projected: (y) => formatCurrency(y.nopat),
      emphasis: true,
    },
    {
      label: "Plus: D&A",
      historical: (y) => formatCurrency(y.da),
      projected: (y) => formatCurrency(y.da),
      indent: true,
    },
    {
      label: "Less: capex",
      historical: (y) => formatCurrency(y.capex),
      projected: (y) => formatCurrency(y.capex),
      indent: true,
    },
    {
      label: "Less: change in NWC",
      historical: (y) => formatCurrency(y.changeInNwc),
      projected: (y) => formatCurrency(y.changeInNwc),
      indent: true,
    },
    {
      label: "Unlevered FCF",
      historical: (y) => formatCurrency(y.ufcf),
      projected: (y) => formatCurrency(y.ufcf),
      emphasis: true,
    },
    {
      label: "Discount factor",
      historical: () => "—",
      projected: (y) => y.discountFactor.toFixed(3),
      indent: true,
    },
    {
      label: "PV of UFCF",
      historical: () => "—",
      projected: (y) => formatCurrency(y.pvUfcf),
      emphasis: true,
    },
  ];

  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full border-collapse text-[12.5px]">
        <thead>
          <tr className="border-b border-border bg-surface">
            <th className="sticky-col min-w-[190px] px-3 py-2 text-left font-medium">Line Item</th>
            {history.map((year) => (
              <th key={`h-${year.fiscalYear}`} className="tabular min-w-[92px] px-3 py-2 text-right font-medium">
                FY{year.fiscalYear}
                <span className="ml-1 text-[10px] font-normal uppercase text-ink-faint">A</span>
              </th>
            ))}
            {forecast.map((year, i) => (
              <th
                key={`f-${year.fiscalYear}`}
                className={`tabular min-w-[92px] px-3 py-2 text-right font-medium text-accent ${
                  i === 0 ? "border-l-2 border-accent" : ""
                }`}
              >
                FY{year.fiscalYear}
                <span className="ml-1 text-[10px] font-normal uppercase opacity-70">E</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.label}
              className={`border-b border-border last:border-0 ${row.emphasis ? "font-semibold" : ""}`}
            >
              <td className="sticky-col px-3 py-1.5" style={{ paddingLeft: row.indent ? 24 : 12 }}>
                {row.label}
              </td>
              {history.map((year) => (
                <td key={`h-${year.fiscalYear}`} className="tabular px-3 py-1.5 text-right text-ink-muted">
                  {row.historical(year)}
                </td>
              ))}
              {forecast.map((year, i) => (
                <td
                  key={`f-${year.fiscalYear}`}
                  className={`tabular px-3 py-1.5 text-right ${i === 0 ? "border-l-2 border-accent" : ""}`}
                >
                  {row.projected(year)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
