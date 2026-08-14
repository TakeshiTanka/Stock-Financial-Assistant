"use client";

import { useMemo, useState } from "react";
import { Segmented } from "@/components/ui/Controls";
import { AssumptionsPanel } from "@/components/valuation/AssumptionsPanel";
import { ForecastTable } from "@/components/valuation/ForecastTable";
import { MissingInputs, WarningBanner } from "@/components/valuation/MissingInputs";
import { SensitivityTable } from "@/components/valuation/SensitivityTable";
import { ValuationSummary } from "@/components/valuation/ValuationSummary";
import { formatDate } from "@/lib/format";
import { runDcf } from "@/lib/valuation/dcf";
import { SCENARIO_ORDER, buildScenarios } from "@/lib/valuation/scenarios";
import { buildSensitivityGrid } from "@/lib/valuation/sensitivity";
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
}: {
  anchor: DcfAnchor;
  history: HistoricalYear[];
  baseDrivers: YearAssumptions;
  fallbacks: string[];
}) {
  const seeded = useMemo(() => buildScenarios(baseDrivers), [baseDrivers]);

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
        <p className="text-[11.5px] text-ink-faint">
          Anchored to FY{anchor.baseFiscalYear} results
          {anchor.basePeriodEnd ? ` ended ${formatDate(anchor.basePeriodEnd)}` : ""} · balance sheet
          items are as of that date, priced against today&apos;s market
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
