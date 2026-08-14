"use client";

import { PercentInput } from "@/components/ui/Controls";
import type { DcfAssumptions, YearAssumptions } from "@/lib/valuation/types";

interface DriverRow {
  key: keyof YearAssumptions;
  label: string;
  hint: string;
  step?: number;
}

const DRIVERS: DriverRow[] = [
  { key: "revenueGrowth", label: "Revenue growth", hint: "Year-over-year growth applied to the prior year's revenue" },
  { key: "operatingMargin", label: "Operating margin", hint: "EBIT ÷ revenue" },
  { key: "taxRate", label: "Tax rate", hint: "Cash tax on positive EBIT. Losses are taxed at zero, with no carryforward benefit" },
  { key: "daPctRevenue", label: "D&A % of revenue", hint: "Added back — a non-cash charge" },
  { key: "capexPctRevenue", label: "Capex % of revenue", hint: "Subtracted as a cash outflow" },
  {
    key: "nwcPctRevenueChange",
    label: "ΔNWC % of Δrevenue",
    hint: "Working capital absorbed per dollar of incremental revenue. Falling revenue releases working capital",
  },
];

/**
 * Per-year driver editing.
 *
 * Every forecast year is independently editable rather than a single rate
 * applied flat, because the fade from current growth toward the terminal rate is
 * where most of the judgement in a DCF actually sits.
 */
export function AssumptionsPanel({
  assumptions,
  fallbacks,
  onChange,
  onResetScenario,
}: {
  assumptions: DcfAssumptions;
  /** Drivers seeded from a generic default because history couldn't support one. */
  fallbacks: string[];
  onChange: (next: DcfAssumptions) => void;
  onResetScenario: () => void;
}) {
  const setYear = (index: number, key: keyof YearAssumptions, value: number) => {
    const years = assumptions.years.map((year, i) => (i === index ? { ...year, [key]: value } : year));
    onChange({ ...assumptions, years });
  };

  /** Apply one year's value across the whole forecast — the common bulk edit. */
  const fillAcross = (index: number, key: keyof YearAssumptions) => {
    const value = assumptions.years[index][key];
    onChange({ ...assumptions, years: assumptions.years.map((year) => ({ ...year, [key]: value })) });
  };

  return (
    <div className="rounded-lg border border-border bg-raised">
      <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
        <h2 className="text-[13px] font-semibold">Forecast assumptions</h2>
        <button
          type="button"
          onClick={onResetScenario}
          className="text-[11.5px] text-ink-muted transition-colors hover:text-accent"
        >
          Reset to derived defaults
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[12.5px]">
          <thead>
            <tr className="border-b border-border bg-surface">
              <th className="sticky-col min-w-[180px] px-3 py-2 text-left font-medium">Driver</th>
              {assumptions.years.map((_, i) => (
                <th key={i} className="min-w-[84px] px-2 py-2 text-right font-medium">
                  Y{i + 1}
                </th>
              ))}
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {DRIVERS.map((driver) => (
              <tr key={driver.key} className="border-b border-border last:border-0">
                <td className="sticky-col px-3 py-1.5" title={driver.hint}>
                  {driver.label}
                  {fallbacks.includes(driver.key) && (
                    <span
                      className="ml-1 text-ink-faint"
                      title="History did not support a value for this driver; a generic default is in use."
                    >
                      *
                    </span>
                  )}
                </td>
                {assumptions.years.map((year, i) => (
                  <td key={i} className="px-1 py-1">
                    <PercentInput
                      value={year[driver.key]}
                      onChange={(value) => setYear(i, driver.key, value)}
                      title={driver.hint}
                    />
                  </td>
                ))}
                <td className="px-1">
                  <button
                    type="button"
                    onClick={() => fillAcross(0, driver.key)}
                    title="Apply year 1 across all years"
                    className="text-[11px] text-ink-faint transition-colors hover:text-accent"
                  >
                    →
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-end gap-5 border-t border-border px-4 py-3">
        <label className="text-[12px]">
          <div className="mb-1 text-ink-muted">Discount rate (WACC)</div>
          <div className="w-28">
            <PercentInput
              value={assumptions.wacc}
              onChange={(wacc) => onChange({ ...assumptions, wacc })}
              step={0.25}
              title="Must exceed the terminal growth rate"
            />
          </div>
        </label>
        <label className="text-[12px]">
          <div className="mb-1 text-ink-muted">Terminal growth</div>
          <div className="w-28">
            <PercentInput
              value={assumptions.terminalGrowth}
              onChange={(terminalGrowth) => onChange({ ...assumptions, terminalGrowth })}
              step={0.25}
              title="Perpetual growth beyond the forecast. Must stay below WACC"
            />
          </div>
        </label>
        <p className="flex-1 text-[11px] leading-relaxed text-ink-faint">
          {fallbacks.length > 0 && (
            <>
              <span className="font-medium">*</span> seeded from a generic default — history did not
              support a value.{" "}
            </>
          )}
          Defaults are three-year medians of reported results. Cash flows are discounted at
          end-of-year.
        </p>
      </div>
    </div>
  );
}
