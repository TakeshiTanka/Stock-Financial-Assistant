"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { TearSheetPrintButton, useTearSheetChartStatus } from "@/components/tear-sheet/TearSheetActions";
import { TearSheetDocument } from "@/components/tear-sheet/TearSheetDocument";
import {
  availableHistoricalPeriods,
  buildConfiguredTearSheetViewModel,
  type TearSheetData,
} from "@/lib/tear-sheet";
import {
  CAPITAL_STRUCTURE_METRIC_OPTIONS,
  FINANCIAL_METRIC_OPTIONS,
  GROWTH_METRIC_OPTIONS,
  moveTearSheetSection,
  PROFITABILITY_METRIC_OPTIONS,
  TEAR_SHEET_CHART_OPTIONS,
  TEAR_SHEET_SECTIONS,
  VALUATION_METRIC_OPTIONS,
  type TearSheetConfig,
  type TearSheetHistoricalPeriod,
} from "@/lib/tear-sheet-config";
import {
  clearTearSheetPreference,
  getTearSheetPreferenceSnapshot,
  getTearSheetServerSnapshot,
  saveTearSheetPreference,
  subscribeToTearSheetPreferences,
} from "@/lib/tear-sheet-preferences";
import { evaluatePageFit, type PageFitResult } from "@/lib/tear-sheet-readiness";

type PreferenceScope = "global" | "company";
type MetricGroupKey = keyof TearSheetConfig["selectedMetrics"];

const PRINT_CAPACITY_PX = (11 - 14 / 25.4) * 96;

export function TearSheetBuilder({ data }: { data: TearSheetData }) {
  const ticker = data.overview.profile.ticker;
  const [scope, setScope] = useState<PreferenceScope>("company");
  const subscribe = useCallback((onChange: () => void) => subscribeToTearSheetPreferences(onChange), []);
  const getSnapshot = useCallback(() => getTearSheetPreferenceSnapshot(ticker), [ticker]);
  const getServerSnapshot = useCallback(() => getTearSheetServerSnapshot(ticker), [ticker]);
  const preferences = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const config = scope === "global" ? preferences.global : preferences.companyOverride ?? preferences.global;
  const model = useMemo(() => buildConfiguredTearSheetViewModel(data, config), [data, config]);
  const supportedPeriods = useMemo(() => availableHistoricalPeriods(data, config), [data, config]);
  const previewRef = useRef<HTMLDivElement>(null);
  const pageFit = useRenderedPageFit(previewRef, model);
  const chartStatus = useTearSheetChartStatus();

  const update = (next: TearSheetConfig) => saveTearSheetPreference(ticker, scope, next);
  const patchConfig = <K extends keyof TearSheetConfig>(key: K, value: TearSheetConfig[K]) =>
    update({ ...config, [key]: value });

  function toggleMetric(group: MetricGroupKey, id: string) {
    const current = config.selectedMetrics[group] as string[];
    const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
    update({
      ...config,
      selectedMetrics: { ...config.selectedMetrics, [group]: next },
    } as TearSheetConfig);
  }

  function toggleChart(id: TearSheetConfig["selectedCharts"][number]) {
    const selected = config.selectedCharts;
    if (!selected.includes(id) && selected.length >= 4) return;
    patchConfig("selectedCharts", selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id]);
  }

  return (
    <div className="tear-sheet-builder">
      <header className="tear-sheet-builder-toolbar app-chrome">
        <div>
          <h1>Tear Sheet Builder</h1>
          <p>{ticker} · Version {config.version} configuration</p>
        </div>
        <div className="tear-sheet-builder-status" aria-live="polite">
          <Status label="Data" value="Ready" tone="ready" />
          <Status
            label="Charts"
            value={`${chartStatus.readyCharts}/${chartStatus.requiredCharts}`}
            tone={chartStatus.ready ? "ready" : "pending"}
          />
          <Status
            label="Page"
            value={pageFit?.state === "overflow" ? "Over one page" : pageFit ? "One page" : "Measuring"}
            tone={pageFit?.state === "overflow" ? "warning" : pageFit ? "ready" : "pending"}
          />
          <Status label="Print" value={chartStatus.ready ? "Ready" : "Waiting"} tone={chartStatus.ready ? "ready" : "pending"} />
        </div>
        <div className="tear-sheet-builder-actions">
          <Link href={`/company/${ticker}/tear-sheet`} className="tear-sheet-action-secondary">View Static</Link>
          <TearSheetPrintButton />
        </div>
      </header>

      <div className="tear-sheet-builder-layout">
        <aside className="tear-sheet-builder-controls app-chrome" aria-label="Tear Sheet configuration">
          <ControlGroup title="Save Scope">
            <Segmented
              label="Configuration save scope"
              value={scope}
              options={[
                { id: "company", label: `${ticker} override` },
                { id: "global", label: "Global default" },
              ]}
              onChange={(value) => setScope(value as PreferenceScope)}
            />
            <p className="tear-sheet-control-note">
              {scope === "company"
                ? preferences.companyOverride ? `Using the saved ${ticker} override.` : "Inheriting the global default until edited."
                : "Applies to companies without their own override."}
            </p>
          </ControlGroup>

          <ControlGroup title="Presentation">
            <Toggle
              label="Market Snapshot"
              checked={config.marketSnapshot}
              onChange={(checked) => patchConfig("marketSnapshot", checked)}
            />
            <LabeledSelect
              label="History"
              value={String(config.historicalPeriod)}
              onChange={(value) => patchConfig("historicalPeriod", Number(value) as TearSheetHistoricalPeriod)}
              options={[3, 5, 10].map((period) => ({
                id: String(period),
                label: `${period}Y${supportedPeriods.includes(period as TearSheetHistoricalPeriod) ? "" : " · limited"}`,
                disabled: !supportedPeriods.includes(period as TearSheetHistoricalPeriod),
              }))}
            />
            <LabeledSelect
              label="Share basis"
              value={config.shareBasis}
              onChange={(value) => patchConfig("shareBasis", value as TearSheetConfig["shareBasis"])}
              options={[{ id: "splitAdjusted", label: "Split Adjusted" }, { id: "asReported", label: "As Reported" }]}
            />
            <LabeledSelect
              label="DCF emphasis"
              value={config.valuationScenario}
              onChange={(value) => patchConfig("valuationScenario", value as TearSheetConfig["valuationScenario"])}
              options={[
                { id: "all", label: "All Scenarios" },
                { id: "bear", label: "Bear" },
                { id: "base", label: "Base" },
                { id: "bull", label: "Bull" },
              ]}
            />
            <Segmented
              label="Presentation density"
              value={config.density}
              options={[{ id: "compact", label: "Compact" }, { id: "standard", label: "Standard" }]}
              onChange={(value) => patchConfig("density", value as TearSheetConfig["density"])}
            />
            <Segmented
              label="Source disclosure detail"
              value={config.sourceDetail}
              options={[{ id: "compact", label: "Compact Sources" }, { id: "detailed", label: "Detailed Sources" }]}
              onChange={(value) => patchConfig("sourceDetail", value as TearSheetConfig["sourceDetail"])}
            />
            <p className="tear-sheet-control-note">Core source disclosure is always included.</p>
          </ControlGroup>

          <ControlGroup title="Sections">
            <ol className="tear-sheet-section-controls">
              {config.sections.map((section, index) => {
                const label = TEAR_SHEET_SECTIONS.find((item) => item.id === section.id)?.label ?? section.id;
                return (
                  <li key={section.id}>
                    <label><input type="checkbox" checked={section.enabled} onChange={(event) => patchConfig("sections", config.sections.map((item) => item.id === section.id ? { ...item, enabled: event.target.checked } : item))} /><span>{label}</span></label>
                    <span className="tear-sheet-order-buttons">
                      <button type="button" disabled={index === 0} aria-label={`Move ${label} up`} onClick={() => update(moveTearSheetSection(config, section.id, -1))}>↑</button>
                      <button type="button" disabled={index === config.sections.length - 1} aria-label={`Move ${label} down`} onClick={() => update(moveTearSheetSection(config, section.id, 1))}>↓</button>
                    </span>
                  </li>
                );
              })}
            </ol>
          </ControlGroup>

          <ControlGroup title="Metric Groups">
            {(["growth", "profitability", "capitalStructure", "valuation"] as const).map((group) => (
              <Toggle
                key={group}
                label={{ growth: "Growth", profitability: "Profitability", capitalStructure: "Capital Structure", valuation: "Valuation" }[group]}
                checked={config.metricGroups[group]}
                onChange={(checked) => patchConfig("metricGroups", { ...config.metricGroups, [group]: checked })}
              />
            ))}
          </ControlGroup>

          <MetricControl title="Financial Summary" group="financialSummary" options={FINANCIAL_METRIC_OPTIONS} selected={config.selectedMetrics.financialSummary} onToggle={toggleMetric} />
          <MetricControl title="Growth" group="growth" options={GROWTH_METRIC_OPTIONS} selected={config.selectedMetrics.growth} onToggle={toggleMetric} />
          <MetricControl title="Profitability" group="profitability" options={PROFITABILITY_METRIC_OPTIONS} selected={config.selectedMetrics.profitability} onToggle={toggleMetric} />
          <MetricControl title="Capital Structure" group="capitalStructure" options={CAPITAL_STRUCTURE_METRIC_OPTIONS} selected={config.selectedMetrics.capitalStructure} onToggle={toggleMetric} />
          <MetricControl title="Valuation" group="valuation" options={VALUATION_METRIC_OPTIONS} selected={config.selectedMetrics.valuation} onToggle={toggleMetric} />

          <ControlGroup title={`Charts · ${config.selectedCharts.length}/4`}>
            <div className="tear-sheet-choice-list">
              {TEAR_SHEET_CHART_OPTIONS.map((chart) => (
                <label key={chart.id}>
                  <input
                    type="checkbox"
                    checked={config.selectedCharts.includes(chart.id)}
                    disabled={!config.selectedCharts.includes(chart.id) && config.selectedCharts.length >= 4}
                    onChange={() => toggleChart(chart.id)}
                  />
                  <span>{chart.label}</span>
                </label>
              ))}
            </div>
          </ControlGroup>

          {model.warnings.length ? (
            <section className="tear-sheet-builder-warnings" aria-labelledby="tear-builder-warning-heading">
              <h2 id="tear-builder-warning-heading">Issuer Notes</h2>
              <ul>{model.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
            </section>
          ) : null}

          {pageFit?.state === "overflow" ? (
            <section className="tear-sheet-builder-overflow" role="alert">
              <h2>This configuration exceeds one page</h2>
              <p>Switch to Compact, remove a chart, or hide a section. Nothing has been removed automatically.</p>
            </section>
          ) : null}

          <button
            type="button"
            className="tear-sheet-reset"
            onClick={() => clearTearSheetPreference(ticker, scope)}
          >
            Reset to Default
          </button>
        </aside>

        <section className="tear-sheet-builder-preview" ref={previewRef} aria-label="Live Tear Sheet preview">
          <TearSheetDocument model={model} showActions={false} />
        </section>
      </div>
    </div>
  );
}

function useRenderedPageFit(
  previewRef: React.RefObject<HTMLDivElement | null>,
  model: ReturnType<typeof buildConfiguredTearSheetViewModel>,
): PageFitResult | null {
  const [result, setResult] = useState<PageFitResult | null>(null);

  useEffect(() => {
    const preview = previewRef.current;
    const paper = preview?.querySelector<HTMLElement>(".tear-sheet-paper");
    const end = paper?.querySelector<HTMLElement>("[data-page-fit-end]");
    if (!paper || !end) return;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const paperRect = paper.getBoundingClientRect();
        const endRect = end.getBoundingClientRect();
        const paddingBottom = Number.parseFloat(getComputedStyle(paper).paddingBottom) || 0;
        setResult(evaluatePageFit(endRect.bottom - paperRect.top + paddingBottom, PRINT_CAPACITY_PX));
      });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(paper);
    observer.observe(end);
    document.addEventListener("tear-sheet-chart-ready", measure);
    measure();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener("tear-sheet-chart-ready", measure);
    };
  }, [previewRef, model]);

  return result;
}

function ControlGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return <fieldset className="tear-sheet-control-group"><legend>{title}</legend>{children}</fieldset>;
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <label className="tear-sheet-toggle"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /><span>{label}</span></label>;
}

function Segmented({ label, value, options, onChange }: { label: string; value: string; options: Array<{ id: string; label: string }>; onChange: (value: string) => void }) {
  return (
    <fieldset className="tear-sheet-segmented"><legend className="sr-only">{label}</legend>
      {options.map((option) => <button key={option.id} type="button" aria-pressed={value === option.id} onClick={() => onChange(option.id)}>{option.label}</button>)}
    </fieldset>
  );
}

function LabeledSelect({ label, value, options, onChange }: { label: string; value: string; options: Array<{ id: string; label: string; disabled?: boolean }>; onChange: (value: string) => void }) {
  return <label className="tear-sheet-select"><span>{label}</span><select value={value} onChange={(event) => onChange(event.target.value)}>{options.map((option) => <option key={option.id} value={option.id} disabled={option.disabled}>{option.label}</option>)}</select></label>;
}

function MetricControl({ title, group, options, selected, onToggle }: { title: string; group: MetricGroupKey; options: ReadonlyArray<{ id: string; label: string }>; selected: readonly string[]; onToggle: (group: MetricGroupKey, id: string) => void }) {
  return (
    <details className="tear-sheet-metric-control">
      <summary><span>{title}</span><span>{selected.length}/{options.length}</span></summary>
      <div className="tear-sheet-choice-list">
        {options.map((option) => <label key={option.id}><input type="checkbox" checked={selected.includes(option.id)} onChange={() => onToggle(group, option.id)} /><span>{option.label}</span></label>)}
      </div>
    </details>
  );
}

function Status({ label, value, tone }: { label: string; value: string; tone: "ready" | "pending" | "warning" }) {
  return <span data-tone={tone}><span>{label}</span><strong>{value}</strong></span>;
}
