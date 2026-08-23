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
import {
  buildDcfSensitivityMatrix,
  type SensitivityGridSize,
} from "@/lib/valuation/sensitivity";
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
  const [sensitivitySize, setSensitivitySize] = useState<SensitivityGridSize>(5);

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

  const sensitivity = useMemo(
    () => buildDcfSensitivityMatrix(anchor, assumptions, { scenarioId: active, size: sensitivitySize }),
    [active, anchor, assumptions, sensitivitySize],
  );

  const update = (next: DcfAssumptions) =>
    setAssumptionsByScenario((current) => ({ ...current, [active]: next }));

  const reset = () =>
    setAssumptionsByScenario((current) => ({ ...current, [active]: seeded[active].assumptions }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-[11px] text-ink-faint">
        <span>{seeded[active].description}</span>
        <span className="text-right leading-relaxed">
          Base FY{anchor.baseFiscalYear}
          {anchor.basePeriodEnd ? ` ended ${formatDate(anchor.basePeriodEnd)}` : ""} · net debt per{" "}
          {anchor.balanceSheetForm ?? "latest filing"}
          {anchor.balanceSheetDate ? ` ${formatDate(anchor.balanceSheetDate)}` : ""}
          {anchor.priceDate ? ` · price ${formatDate(anchor.priceDate)}` : ""}
        </span>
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

          <ValuationSummary
            result={outcome.result}
            scenarios={scenarioPrices}
            active={active}
            onSelect={setActive}
          />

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
              label="Terminal method"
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

          <div className="dcf-sensitivity-size-control">
            <span>Grid Size</span>
            <Segmented
              label="Sensitivity grid size"
              value={String(sensitivitySize)}
              options={[{ id: "5", label: "5×5" }, { id: "7", label: "7×7" }]}
              onChange={(value) => setSensitivitySize(Number(value) as SensitivityGridSize)}
            />
          </div>

          <SensitivityTable
            key={`${active}-${assumptions.terminalMethod}-${sensitivitySize}-${assumptions.wacc}-${assumptions.terminalGrowth}-${assumptions.exitMultiple}`}
            matrix={sensitivity}
            scenarioLabel={seeded[active].label}
          />
        </>
      )}
    </div>
  );
}
