"use client";

import { formatPercent, formatPrice } from "@/lib/format";
import type { SensitivityGrid } from "@/lib/valuation/sensitivity";

/**
 * Implied share price across WACC and terminal growth.
 *
 * Cells are shaded against the current market price rather than against the
 * model's own center, so the table answers "where does this stop being cheap?"
 * instead of merely restating the base case.
 */
export function SensitivityTable({
  grid,
  currentPrice,
}: {
  grid: SensitivityGrid;
  currentPrice: number | null;
}) {
  return (
    <div className="rounded-lg border border-border bg-raised">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-2.5">
        <h2 className="text-[13px] font-semibold">Implied price: WACC vs terminal growth</h2>
        <span className="text-[11px] text-ink-faint">
          {currentPrice !== null
            ? `Shaded against the current price of ${formatPrice(currentPrice)}`
            : "No market price available for comparison"}
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[12.5px]">
          <thead>
            <tr className="border-b border-border bg-surface">
              <th className="sticky-col px-3 py-2 text-left font-medium">
                WACC \ g
              </th>
              {grid.terminalGrowth.values.map((g, i) => (
                <th
                  key={g}
                  className={`tabular min-w-[76px] px-3 py-2 text-right font-medium ${
                    i === grid.terminalGrowth.currentIndex ? "text-accent" : ""
                  }`}
                >
                  {formatPercent(g, 2)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.rows.map((row, rowIndex) => (
              <tr key={grid.wacc.values[rowIndex]} className="border-b border-border last:border-0">
                <td
                  className={`sticky-col tabular px-3 py-1.5 font-medium ${
                    rowIndex === grid.wacc.currentIndex ? "text-accent" : ""
                  }`}
                >
                  {formatPercent(grid.wacc.values[rowIndex], 2)}
                </td>
                {row.map((price, colIndex) => {
                  const isCenter =
                    rowIndex === grid.wacc.currentIndex && colIndex === grid.terminalGrowth.currentIndex;
                  return (
                    <td
                      key={colIndex}
                      className={`tabular px-3 py-1.5 text-right ${cellTone(price, currentPrice)} ${
                        isCenter ? "font-semibold outline outline-1 outline-accent" : ""
                      }`}
                      title={
                        price === null
                          ? "Terminal growth meets or exceeds WACC — no finite value exists here"
                          : undefined
                      }
                    >
                      {price === null ? "—" : formatPrice(price)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Green above the market price, red below, neutral when there is nothing to compare against. */
function cellTone(price: number | null, currentPrice: number | null): string {
  if (price === null || currentPrice === null || currentPrice <= 0) return "text-ink-muted";
  const ratio = price / currentPrice;
  if (ratio >= 1.25) return "bg-positive/15 text-positive";
  if (ratio >= 1.0) return "bg-positive/5 text-positive";
  if (ratio >= 0.75) return "bg-negative/5 text-negative";
  return "bg-negative/15 text-negative";
}
