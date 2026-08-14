"use client";

import { useMemo, useState } from "react";
import { Segmented } from "@/components/ui/Controls";
import { AssumptionsPanel } from "@/components/valuation/AssumptionsPanel";
import { ForecastTable } from "@/components/valuation/ForecastTable";
import { MissingInputs, WarningBanner } from "@/components/valuation/MissingInputs";
import { SensitivityTable } from "@/components/valuation/SensitivityTable";
import { ValuationSummary } from "@/components/valuation/ValuationSummary";
import { WaccPanel } from "@/components/valuation/WaccPanel";
import { formatDate } from "@/lib/format";
import { runDcf } from "@/lib/valuation/dcf";
import { SCENARIO_ORDER, buildScenarios } from "@/lib/valuation/scenarios";
import { buildSensitivityGrid } from "@/lib/valuation/sensitivity";
import type { WaccInputs, WaccOutcome } from "@/lib/valuation/wacc";
import type {
  DcfAnchor,
  DcfAssumptions,
  HistoricalYear,
  ScenarioId,
  YearAssumptions,
} from "@/lib/valuation/types";

/**
 * Client shell for the DCF.
 *
 * Holds only UI state — the selected scenario and each scenario's assumptions.
 * Every number on screen comes from `runDcf`, so no financial arithmetic lives
 * in this component or any of its children.
 */
export function DcfWorkbench({
  anchor,
  history,
  baseDrivers,
  fallbacks,
  waccInputs,
  waccOutcome,
}: {
  anchor: DcfAnchor;
  history: HistoricalYear[];
  baseDrivers: YearAssumptions;
  fallbacks: string[];
  waccInputs: WaccInputs;
  waccOutcome: WaccOutcome;
}) {
  const calculatedWacc = waccOutcome.ok ? waccOutcome.build.calculatedWacc : null;

  // Scenarios start from the calculated WACC when one exists, and fall back to
  // the stated placeholder otherwise — flagged as `custom` so the UI never
  // presents a stand-in as a computed figure.
  const seeded = useMemo(
    () =>
      buildScenarios(baseDrivers, undefined, {
        baseWacc: calculatedWacc ?? undefined,
        waccMode: calculatedWacc !== null ? "calculated" : "custom",
      }),
    [baseDrivers, calculatedWacc],
  );

  // Each scenario keeps its own assumptions. Editing one leaves the others
  // untouched, so switching tabs compares genuinely independent cases.
  const [assumptionsByScenario, setAssumptionsByScenario] = useState<
    Record<ScenarioId, DcfAssumptions>
  >(() => ({
    bear: seeded.bear.assumptions,
    base: seeded.base.assumptions,
    bull: seeded.bull.assumptions,
  }));
  const [active, setActive] = useState<ScenarioId>("base");

  const assumptions = assumptionsByScenario[active];

  const outcome = useMemo(() => runDcf(anchor, assumptions), [anchor, assumptions]);

  // Every scenario is priced for the comparison strip, not just the active one.
  const scenarioPrices = useMemo(
    () =>
      SCENARIO_ORDER.map((id) => {
        const result = runDcf(anchor, assumptionsByScenario[id]);
        return {
          id,
          label: seeded[id].label,
          description: seeded[id].description,
          price: result.ok ? result.result.impliedSharePrice : null,
          upside: result.ok ? result.result.upside : null,
        };
      }),
    [anchor, assumptionsByScenario, seeded],
  );

  const grid = useMemo(
    () => (outcome.ok ? buildSensitivityGrid(anchor, assumptions) : null),
    [anchor, assumptions, outcome.ok],
  );

  const update = (next: DcfAssumptions) =>
    setAssumptionsByScenario((current) => ({ ...current, [active]: next }));

  const reset = () =>
    setAssumptionsByScenario((current) => ({ ...current, [active]: seeded[active].assumptions }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 text-[12px]">
          <Segmented
            options={SCENARIO_ORDER.map((id) => ({ id, label: seeded[id].label }))}
            value={active}
            onChange={(id) => setActive(id as ScenarioId)}
          />
          <span className="text-ink-faint">{seeded[active].description}</span>
        </div>
        <p className="text-right text-[11.5px] leading-relaxed text-ink-faint">
          Forecast base: FY{anchor.baseFiscalYear}
          {anchor.basePeriodEnd ? ` ended ${formatDate(anchor.basePeriodEnd)}` : ""}
          <br />
          {/* The bridge and the price come from different dates; both are stated
              rather than implying the balance sheet is live. */}
          Net debt per {anchor.balanceSheetForm ?? "latest filing"}
          {anchor.balanceSheetDate ? ` dated ${formatDate(anchor.balanceSheetDate)}` : ""} · price
          {anchor.priceDate ? ` as of ${formatDate(anchor.priceDate)}` : " current"}
        </p>
      </div>

      {!outcome.ok ? (
        <MissingInputs
          missing={outcome.missing}
          warnings={outcome.warnings}
          companyName={anchor.companyName}
        />
      ) : (
        <>
          {outcome.result.warnings.map((warning) => (
            <WarningBanner key={warning.code} warning={warning} />
          ))}

          <ValuationSummary result={outcome.result} />

          <div className="grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-3">
            {scenarioPrices.map((scenario) => (
              <button
                key={scenario.id}
                type="button"
                onClick={() => setActive(scenario.id)}
                className={`bg-raised px-4 py-2.5 text-left transition-colors ${
                  scenario.id === active ? "ring-1 ring-inset ring-accent" : "hover:bg-surface"
                }`}
              >
                <div className="text-[11px] uppercase tracking-wide text-ink-faint">
                  {scenario.label}
                </div>
                <div className="tabular mt-0.5 text-[16px] font-semibold">
                  {scenario.price === null ? "—" : `$${scenario.price.toFixed(2)}`}
                </div>
                <div
                  className={`tabular text-[11.5px] ${
                    scenario.upside === null
                      ? "text-ink-faint"
                      : scenario.upside >= 0
                        ? "text-positive"
                        : "text-negative"
                  }`}
                >
                  {scenario.upside === null
                    ? "no price"
                    : `${scenario.upside >= 0 ? "+" : ""}${(scenario.upside * 100).toFixed(1)}%`}
                </div>
              </button>
            ))}
          </div>

          <WaccPanel
            inputs={waccInputs}
            outcome={waccOutcome}
            activeWacc={assumptions.wacc}
            mode={assumptions.waccMode}
            onModeChange={(waccMode) =>
              update({
                ...assumptions,
                waccMode,
                // Switching back to the calculated rate re-adopts it; switching
                // to custom keeps whatever is currently active as the starting
                // point rather than resetting the user's work.
                wacc: waccMode === "calculated" && calculatedWacc !== null ? calculatedWacc : assumptions.wacc,
              })
            }
            onCustomChange={(wacc) => update({ ...assumptions, wacc, waccMode: "custom" })}
          />

          <div className="flex flex-wrap items-center gap-4 rounded-lg border border-border bg-raised px-4 py-2.5 text-[12px]">
            <span className="text-[11px] uppercase tracking-wide text-ink-faint">Terminal method</span>
            <Segmented
              options={[
                { id: "perpetuityGrowth", label: "Perpetuity growth" },
                { id: "exitMultiple", label: "Exit multiple" },
              ]}
              value={assumptions.terminalMethod}
              onChange={(id) =>
                update({ ...assumptions, terminalMethod: id as "perpetuityGrowth" | "exitMultiple" })
              }
            />
            {assumptions.terminalMethod === "exitMultiple" && (
              <label className="flex items-center gap-2 text-ink-muted">
                Exit EV/EBITDA
                <input
                  type="number"
                  step={0.5}
                  min={0}
                  value={assumptions.exitMultiple}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    if (Number.isFinite(next)) update({ ...assumptions, exitMultiple: next });
                  }}
                  className="tabular w-20 rounded border border-border bg-surface px-2 py-1 text-right text-ink outline-none focus:border-accent"
                />
              </label>
            )}
            <span className="text-[11px] text-ink-faint">
              {outcome.ok ? outcome.result.terminalBasis : ""}
            </span>
          </div>

          <AssumptionsPanel
            assumptions={assumptions}
            fallbacks={fallbacks}
            onChange={update}
            onResetScenario={reset}
          />

          <ForecastTable history={history} forecast={outcome.result.forecast} />

          {grid && <SensitivityTable grid={grid} currentPrice={anchor.currentPrice} />}
        </>
      )}
    </div>
  );
}
