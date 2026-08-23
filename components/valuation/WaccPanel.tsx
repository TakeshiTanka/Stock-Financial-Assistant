import { useState } from "react";
import { PercentInput, Segmented } from "@/components/ui/Controls";
import { formatCurrency, formatPercent } from "@/lib/format";
import { SOURCE_LABELS } from "@/lib/provenance";
import type { WaccInputs, WaccOutcome } from "@/lib/valuation/wacc";

/**
 * WACC build-up and the calculated/custom switch.
 *
 * The calculated rate is only offered when every CAPM input is present. When it
 * is not, the panel names the missing inputs instead of showing a number, so a
 * custom rate is visibly a judgement rather than a computation.
 */
export function WaccPanel({
  inputs,
  outcome,
  activeWacc,
  mode,
  onModeChange,
  onCustomChange,
}: {
  inputs: WaccInputs;
  outcome: WaccOutcome;
  activeWacc: number;
  mode: "calculated" | "custom";
  onModeChange: (mode: "calculated" | "custom") => void;
  onCustomChange: (wacc: number) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const calculated = outcome.ok ? outcome.build.calculatedWacc : null;

  return (
    <div className="rounded-lg border border-border bg-raised">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <div className="text-[11px] uppercase tracking-wide text-ink-faint">Calculated WACC</div>
            <div className="tabular text-[15px] font-semibold">
              {calculated === null ? (
                <span className="text-ink-muted">Unavailable</span>
              ) : (
                formatPercent(calculated, 2)
              )}
            </div>
          </div>

          <div>
            <div className="text-[11px] uppercase tracking-wide text-ink-faint">Active WACC</div>
            <div className="tabular text-[15px] font-semibold text-accent">
              {formatPercent(activeWacc, 2)}
            </div>
          </div>

          <Segmented
            options={[
              { id: "calculated", label: "Use calculated" },
              { id: "custom", label: "Use custom" },
            ]}
            value={mode}
            onChange={(id) => onModeChange(id as "calculated" | "custom")}
          />

          {mode === "custom" && (
            <div className="w-24">
              <PercentInput
                value={activeWacc}
                onChange={onCustomChange}
                step={0.25}
                ariaLabel="Custom WACC"
              />
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="text-[11.5px] text-ink-muted transition-colors hover:text-accent"
        >
          {expanded ? "Hide" : "Show"} build-up
        </button>
      </div>

      {calculated === null && (
        <p className="border-t border-border px-4 py-2 text-[11.5px] leading-relaxed text-ink-muted">
          A calculated WACC needs inputs the platform cannot source for free — beta requires a
          returns regression against an index, and there is no feed for the risk-free rate or equity
          risk premium. Supply them in the build-up, or use a custom rate.
        </p>
      )}

      {expanded && (
        <div className="border-t border-border">
          <table className="w-full border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-border bg-surface">
                <th className="px-3 py-1.5 text-left font-medium">Input</th>
                <th className="px-3 py-1.5 text-right font-medium">Value</th>
                <th className="px-3 py-1.5 text-left font-medium">Source</th>
                <th className="px-3 py-1.5 text-left font-medium">Basis</th>
              </tr>
            </thead>
            <tbody>
              <Row label="Risk-free rate" input={inputs.riskFreeRate} format="percent" />
              <Row label="Equity risk premium" input={inputs.equityRiskPremium} format="percent" />
              <Row label="Levered beta" input={inputs.leveredBeta} format="ratio" />
              <Row label="Pre-tax cost of debt" input={inputs.preTaxCostOfDebt} format="percent" />
              <Row label="Tax rate" input={inputs.taxRate} format="percent" />
              <Row label="Market value of equity" input={inputs.equityValue} format="currency" />
              <Row label="Total debt" input={inputs.debtValue} format="currency" />
            </tbody>
          </table>

          {outcome.ok && (
            <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-border px-3 py-2 text-[11.5px] text-ink-muted">
              <span>Cost of equity {formatPercent(outcome.build.costOfEquity, 2)}</span>
              <span>After-tax cost of debt {formatPercent(outcome.build.afterTaxCostOfDebt, 2)}</span>
              <span>Equity weight {formatPercent(outcome.build.equityWeight, 1)}</span>
              <span>Debt weight {formatPercent(outcome.build.debtWeight, 1)}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Row({
  label,
  input,
  format,
}: {
  label: string;
  input: WaccInputs[keyof WaccInputs];
  format: "percent" | "ratio" | "currency";
}) {
  const value =
    input.value === null
      ? "—"
      : format === "percent"
        ? formatPercent(input.value, 2)
        : format === "currency"
          ? formatCurrency(input.value)
          : input.value.toFixed(2);

  return (
    <tr className="border-b border-border last:border-0">
      <td className="px-3 py-1.5">{label}</td>
      <td className="tabular px-3 py-1.5 text-right">{value}</td>
      <td className="px-3 py-1.5">
        <span
          className={`rounded px-1.5 py-0.5 text-[10.5px] ${
            input.source === "missing"
              ? "bg-negative/10 text-negative"
              : "bg-surface text-ink-muted"
          }`}
        >
          {SOURCE_LABELS[input.source]}
        </span>
      </td>
      <td className="px-3 py-1.5 text-[11.5px] text-ink-faint">{input.note}</td>
    </tr>
  );
}
