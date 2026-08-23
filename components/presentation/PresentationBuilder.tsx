"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { PresentationPrintButton, usePresentationReadiness } from "@/components/presentation/PresentationActions";
import { PresentationDocument } from "@/components/presentation/PresentationDocument";
import {
  availablePresentationHistoricalPeriods,
  availableSlideHistoricalPeriods,
  buildPresentationViewModel,
  type PresentationData,
  type PresentationViewModel,
} from "@/lib/presentation";
import {
  CAPITAL_ALLOCATION_METRIC_OPTIONS,
  FCF_METRIC_OPTIONS,
  OVERVIEW_METRIC_OPTIONS,
  PRESENTATION_CHART_OPTIONS,
  PRESENTATION_COMPS_METRIC_OPTIONS,
  PRESENTATION_HISTORICAL_VALUATION_OPTIONS,
  PRESENTATION_SLIDE_TYPES,
  PRESENTATION_VALUATION_SUMMARY_METHODS,
  PRESENTATION_VALUATION_METRIC_OPTIONS,
  SHARE_COUNT_METRIC_OPTIONS,
  addPresentationSlide,
  duplicatePresentationSlide,
  movePresentationSlide,
  removePresentationSlide,
  resetPresentationSlide,
  type PresentationConfig,
  type PresentationHistoricalPeriod,
  type PresentationSlideConfig,
  type PresentationSlideType,
} from "@/lib/presentation-config";
import {
  getCompsPreferenceSnapshot,
  getCompsServerSnapshot,
  saveCompsPreference,
  subscribeToCompsPreferences,
} from "@/lib/comps/preferences";
import { defaultCompsConfig } from "@/lib/comps/config";
import type {
  ComparableCompany,
  PeerLoadFailure,
  PeerLoadResponse,
} from "@/lib/comps/types";
import {
  clearPresentationPreference,
  getPresentationPreferenceSnapshot,
  getPresentationServerSnapshot,
  savePresentationPreference,
  subscribeToPresentationPreferences,
} from "@/lib/presentation-preferences";
import { evaluateSlideFit, type SlideFitResult } from "@/lib/presentation-readiness";
import {
  PRESENTATION_SNAPSHOT_MAX_BYTES,
  PRESENTATION_SNAPSHOT_MIME,
  type PresentationExportSnapshot,
  type PresentationSourceState,
} from "@/lib/presentation-snapshot";
import {
  FINANCIAL_METRIC_OPTIONS,
  PROFITABILITY_METRIC_OPTIONS,
} from "@/lib/tear-sheet-config";

type PreferenceScope = "global" | "company";

type SnapshotStatus = {
  label: "Local" | "Creating" | "Importing" | "Matched" | "Changed" | "Unverified" | "Error";
  tone: "ready" | "pending" | "warning";
  message: string | null;
};

interface SnapshotCreateResponse {
  serializedSnapshot: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  peerFailures: PeerLoadFailure[];
}

interface SnapshotReconstructionResponse {
  snapshot: PresentationExportSnapshot;
  model: PresentationViewModel;
  sourceState: PresentationSourceState;
  peerFailures: PeerLoadFailure[];
}

async function snapshotResponseError(response: Response): Promise<string> {
  try {
    const payload = await response.json() as { error?: unknown };
    if (typeof payload.error === "string" && payload.error.length) return payload.error.slice(0, 240);
  } catch {
    // The status-based message below remains deterministic for a non-JSON failure.
  }
  return `Snapshot service returned ${response.status}.`;
}

function sourceStateStatus(state: PresentationSourceState, peerFailures: number): SnapshotStatus {
  const peers = peerFailures ? ` ${peerFailures} configured peer${peerFailures === 1 ? "" : "s"} could not be loaded.` : "";
  if (state === "matches") {
    return { label: "Matched", tone: peerFailures ? "warning" : "ready", message: `Snapshot configuration and canonical source state match.${peers}` };
  }
  if (state === "changed") {
    return { label: "Changed", tone: "warning", message: `Snapshot configuration was reproduced with current canonical data, but the source state has changed.${peers}` };
  }
  return { label: "Unverified", tone: "warning", message: `Snapshot configuration was reproduced, but the legacy source state cannot be verified.${peers}` };
}

function usePresentationPeers(ticker: string): {
  tickers: string[];
  peers: ComparableCompany[];
  failures: PeerLoadFailure[];
  requested: number;
  status: "idle" | "loading" | "ready" | "error";
} {
  const subscribe = useCallback((onChange: () => void) => subscribeToCompsPreferences(onChange), []);
  const getSnapshot = useCallback(() => getCompsPreferenceSnapshot(ticker), [ticker]);
  const getServerSnapshot = useCallback(() => getCompsServerSnapshot(ticker), [ticker]);
  const config = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [peers, setPeers] = useState<ComparableCompany[]>([]);
  const [failures, setFailures] = useState<PeerLoadFailure[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const peerKey = useMemo(() => config.peers.join(","), [config.peers]);

  useEffect(() => {
    if (!peerKey) {
      const clearTimer = window.setTimeout(() => {
        setPeers([]);
        setFailures([]);
        setStatus("idle");
      }, 0);
      return () => window.clearTimeout(clearTimer);
    }
    const controller = new AbortController();
    const loadingTimer = window.setTimeout(() => setStatus("loading"), 0);
    void (async () => {
      try {
        const response = await fetch(`/api/comps?tickers=${encodeURIComponent(peerKey)}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Peer service returned ${response.status}.`);
        const payload = await response.json() as PeerLoadResponse;
        const byTicker = new Map(payload.peers.map((peer) => [peer.ticker, peer]));
        setPeers(config.peers.flatMap((peerTicker) => {
          const peer = byTicker.get(peerTicker);
          return peer ? [peer] : [];
        }));
        setFailures(payload.failures);
        setStatus("ready");
      } catch (error) {
        if (controller.signal.aborted) return;
        setPeers([]);
        setFailures([{
          ticker: "Peer group",
          reason: error instanceof Error ? error.message : "Peer data could not be loaded.",
        }]);
        setStatus("error");
      }
    })();
    return () => {
      window.clearTimeout(loadingTimer);
      controller.abort();
    };
  }, [config.peers, peerKey]);

  return { tickers: config.peers, peers, failures, requested: config.peers.length, status };
}

export function PresentationBuilder({ data }: { data: PresentationData }) {
  const ticker = data.overview.profile.ticker;
  const [scope, setScope] = useState<PreferenceScope>("company");
  const [selectedSlideId, setSelectedSlideId] = useState("");
  const [newSlideType, setNewSlideType] = useState<PresentationSlideType>("financialPerformance");
  const [snapshotModel, setSnapshotModel] = useState<PresentationViewModel | null>(null);
  const [snapshotStatus, setSnapshotStatus] = useState<SnapshotStatus>({ label: "Local", tone: "ready", message: null });
  const [snapshotBusy, setSnapshotBusy] = useState(false);
  const previewRef = useRef<HTMLElement>(null);
  const snapshotInputRef = useRef<HTMLInputElement>(null);
  const subscribe = useCallback((onChange: () => void) => subscribeToPresentationPreferences(onChange), []);
  const getSnapshot = useCallback(() => getPresentationPreferenceSnapshot(ticker), [ticker]);
  const getServerSnapshot = useCallback(() => getPresentationServerSnapshot(ticker), [ticker]);
  const preferences = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const peerData = usePresentationPeers(ticker);
  const config = scope === "global" ? preferences.global : preferences.companyOverride ?? preferences.global;
  const configuredData = useMemo((): PresentationData => data.valuation ? ({
    ...data,
    valuation: {
      ...data.valuation,
      compsPeers: peerData.peers,
      compsFailures: peerData.failures,
    },
  }) : data, [data, peerData.failures, peerData.peers]);
  const localModel = useMemo(() => buildPresentationViewModel(configuredData, config), [configuredData, config]);
  const model = snapshotModel ?? localModel;
  const scale = usePresentationScale(previewRef);
  const fit = usePresentationFit(previewRef, model);
  const readiness = usePresentationReadiness();
  const activeSlideId = config.slides.some(({ id }) => id === selectedSlideId)
    ? selectedSlideId
    : config.slides[0]?.id ?? "";
  const selectedSlide = config.slides.find(({ id }) => id === activeSlideId) ?? config.slides[0];
  const selectedModel = model.slides.find(({ id }) => id === selectedSlide?.id) ?? model.slides[0];
  const supportedDeckPeriods = useMemo(
    () => availablePresentationHistoricalPeriods(data, config),
    [data, config],
  );
  const supportedSlidePeriods = useMemo(
    () => selectedSlide ? availableSlideHistoricalPeriods(data, config, selectedSlide) : [],
    [data, config, selectedSlide],
  );
  const overflowIds = Object.entries(fit).filter(([, result]) => result.state === "overflow").map(([id]) => id);

  useEffect(() => {
    if (!activeSlideId) return;
    const preview = previewRef.current;
    const stage = preview?.querySelector<HTMLElement>(`#presentation-stage-${CSS.escape(activeSlideId)}`);
    if (preview && stage) {
      const previewRect = preview.getBoundingClientRect();
      const stageRect = stage.getBoundingClientRect();
      preview.scrollTo({
        top: Math.max(preview.scrollTop + stageRect.top - previewRect.top - 12, 0),
        behavior: "smooth",
      });
    }
  }, [activeSlideId]);

  const update = (next: PresentationConfig) => {
    setSnapshotModel(null);
    setSnapshotStatus({ label: "Local", tone: "ready", message: "Snapshot reproduction ended because the deck was edited." });
    savePresentationPreference(ticker, scope, next);
  };
  const patchDeck = <K extends keyof PresentationConfig>(key: K, value: PresentationConfig[K]) =>
    update({ ...config, [key]: value });
  const patchSlide = (patch: Partial<PresentationSlideConfig>) => {
    if (!selectedSlide) return;
    update({
      ...config,
      slides: config.slides.map((slide) => slide.id === selectedSlide.id
        ? { ...slide, ...patch } as PresentationSlideConfig
        : slide),
    });
  };

  function toggleMetric(id: string) {
    if (!selectedSlide || !("selectedMetrics" in selectedSlide)) return;
    const metrics = selectedSlide.selectedMetrics as string[];
    patchSlide({ selectedMetrics: metrics.includes(id) ? metrics.filter((item) => item !== id) : [...metrics, id] } as Partial<PresentationSlideConfig>);
  }

  function addSlide() {
    const next = addPresentationSlide(config, newSlideType);
    update(next);
    setSelectedSlideId(next.slides.at(-1)?.id ?? selectedSlideId);
  }

  function duplicateSlide() {
    if (!selectedSlide) return;
    const next = duplicatePresentationSlide(config, selectedSlide.id);
    const sourceIndex = config.slides.findIndex(({ id }) => id === selectedSlide.id);
    update(next);
    setSelectedSlideId(next.slides[sourceIndex + 1]?.id ?? selectedSlide.id);
  }

  function removeSlide() {
    if (!selectedSlide) return;
    const index = config.slides.findIndex(({ id }) => id === selectedSlide.id);
    const next = removePresentationSlide(config, selectedSlide.id);
    update(next);
    setSelectedSlideId(next.slides[Math.min(index, next.slides.length - 1)]?.id ?? "");
  }

  async function exportSnapshot() {
    setSnapshotBusy(true);
    setSnapshotStatus({ label: "Creating", tone: "pending", message: "Resolving the canonical source state for this deck." });
    try {
      const response = await fetch("/api/presentation-snapshot?action=create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticker,
          presentationConfig: config,
          peerTickers: peerData.tickers,
        }),
      });
      if (!response.ok) throw new Error(await snapshotResponseError(response));
      const payload = await response.json() as SnapshotCreateResponse;
      const blob = new Blob([payload.serializedSnapshot], { type: payload.mimeType || PRESENTATION_SNAPSHOT_MIME });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = payload.filename;
      anchor.click();
      URL.revokeObjectURL(url);
      setSnapshotStatus({
        label: "Matched",
        tone: payload.peerFailures.length ? "warning" : "ready",
        message: `Snapshot exported (${payload.sizeBytes.toLocaleString()} bytes).${payload.peerFailures.length ? ` ${payload.peerFailures.length} peer failures are recorded in the source state.` : ""}`,
      });
    } catch (error) {
      setSnapshotStatus({
        label: "Error",
        tone: "warning",
        message: error instanceof Error ? error.message : "Snapshot export failed.",
      });
    } finally {
      setSnapshotBusy(false);
    }
  }

  async function importSnapshot(file: File) {
    if (file.size > PRESENTATION_SNAPSHOT_MAX_BYTES) {
      setSnapshotStatus({
        label: "Error",
        tone: "warning",
        message: `Snapshot exceeds the ${PRESENTATION_SNAPSHOT_MAX_BYTES.toLocaleString()}-byte limit.`,
      });
      return;
    }
    setSnapshotBusy(true);
    setSnapshotStatus({ label: "Importing", tone: "pending", message: "Validating and reconstructing the snapshot on the server." });
    try {
      const response = await fetch(`/api/presentation-snapshot?action=reconstruct&ticker=${encodeURIComponent(ticker)}`, {
        method: "POST",
        headers: { "Content-Type": PRESENTATION_SNAPSHOT_MIME },
        body: await file.text(),
      });
      if (!response.ok) throw new Error(await snapshotResponseError(response));
      const payload = await response.json() as SnapshotReconstructionResponse;
      const importedConfig = payload.snapshot.presentationConfig;
      const peerConfig = { ...defaultCompsConfig(), peers: payload.snapshot.peerTickers };
      savePresentationPreference(ticker, "company", importedConfig);
      saveCompsPreference(ticker, peerConfig);
      setScope("company");
      setSelectedSlideId(importedConfig.slides[0]?.id ?? "");
      setSnapshotModel(payload.model);
      setSnapshotStatus(sourceStateStatus(payload.sourceState, payload.peerFailures.length));
    } catch (error) {
      setSnapshotModel(null);
      setSnapshotStatus({
        label: "Error",
        tone: "warning",
        message: error instanceof Error ? error.message : "Snapshot import failed.",
      });
    } finally {
      setSnapshotBusy(false);
      if (snapshotInputRef.current) snapshotInputRef.current.value = "";
    }
  }

  function resetDeck() {
    setSnapshotModel(null);
    setSnapshotStatus({ label: "Local", tone: "ready", message: null });
    clearPresentationPreference(ticker, scope);
  }

  return (
    <div className="presentation-builder">
      <header className="presentation-builder-toolbar app-chrome">
        <div>
          <h1>Presentation Builder</h1>
          <p>{ticker} · 16:9 research presentation · Version {config.version}</p>
        </div>
        <div className="presentation-builder-status" aria-live="polite">
          <Status label="Slides" value={`${model.enabledSlides.length}/${model.slides.length}`} tone="ready" />
          <Status label="Peers" value={peerData.requested ? `${peerData.peers.length}/${peerData.requested}` : "None"} tone={peerData.status === "error" ? "warning" : peerData.status === "loading" ? "pending" : "ready"} />
          <Status label="Charts" value={`${readiness.readyCharts}/${readiness.requiredCharts}`} tone={readiness.chartsReady ? "ready" : "pending"} />
          <Status label="Fit" value={overflowIds.length ? `${overflowIds.length} over` : "All fit"} tone={overflowIds.length ? "warning" : "ready"} />
          <Status label="Export" value={readiness.chartsReady && !overflowIds.length ? "Ready" : "Waiting"} tone={readiness.chartsReady && !overflowIds.length ? "ready" : "pending"} />
          <Status label="Snapshot" value={snapshotStatus.label} tone={snapshotStatus.tone} />
        </div>
        <div className="presentation-builder-actions">
          <Link href={`/company/${ticker}/presentation`} className="presentation-secondary-action">View Default</Link>
          <button type="button" className="presentation-secondary-action" onClick={exportSnapshot} disabled={snapshotBusy}>
            Export Snapshot
          </button>
          <label className="presentation-secondary-action presentation-snapshot-import" aria-disabled={snapshotBusy ? "true" : undefined}>
            Import Snapshot
            <input
              ref={snapshotInputRef}
              type="file"
              accept={`${PRESENTATION_SNAPSHOT_MIME},application/json,.json`}
              disabled={snapshotBusy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void importSnapshot(file);
              }}
            />
          </label>
          <PresentationPrintButton overflow={overflowIds.length > 0} />
        </div>
      </header>

      {snapshotStatus.message ? (
        <p
          className="presentation-snapshot-message app-chrome"
          role={snapshotStatus.label === "Error" ? "alert" : "status"}
          data-tone={snapshotStatus.tone}
        >
          {snapshotStatus.message}
        </p>
      ) : null}

      <div className="presentation-builder-layout">
        <aside className="presentation-slide-sidebar app-chrome" aria-label="Presentation slides">
          <fieldset className="presentation-control-group">
            <legend>Save Scope</legend>
            <Segmented
              label="Presentation save scope"
              value={scope}
              options={[{ id: "company", label: `${ticker} override` }, { id: "global", label: "Global default" }]}
              onChange={(value) => setScope(value as PreferenceScope)}
            />
            <p className="presentation-control-note">
              {scope === "company"
                ? preferences.companyOverride ? `Using the saved ${ticker} presentation.` : "Inheriting the global presentation until edited."
                : "Applies to companies without a saved override."}
            </p>
          </fieldset>

          <div className="presentation-add-slide">
            <label><span>Add slide</span><select value={newSlideType} onChange={(event) => setNewSlideType(event.target.value as PresentationSlideType)}>{PRESENTATION_SLIDE_TYPES.map((type) => <option key={type.id} value={type.id}>{type.label}</option>)}</select></label>
            <button type="button" onClick={addSlide} disabled={config.slides.length >= 20}>Add</button>
          </div>

          <ol className="presentation-slide-list">
            {config.slides.map((slide, index) => (
              <li key={slide.id} data-selected={slide.id === selectedSlide?.id ? "true" : "false"} data-enabled={slide.enabled ? "true" : "false"}>
                <button type="button" onClick={() => setSelectedSlideId(slide.id)} aria-current={slide.id === selectedSlide?.id ? "true" : undefined}>
                  <span>{index + 1}</span><span><strong>{slide.title}</strong><small>{slideTypeLabel(slide.type)}{slide.enabled ? "" : " · excluded"}</small></span>
                </button>
              </li>
            ))}
          </ol>

          {selectedSlide ? (
            <div className="presentation-slide-actions">
              <button type="button" title="Move slide up" aria-label={`Move ${selectedSlide.title} up`} disabled={config.slides[0]?.id === selectedSlide.id} onClick={() => update(movePresentationSlide(config, selectedSlide.id, -1))}>↑</button>
              <button type="button" title="Move slide down" aria-label={`Move ${selectedSlide.title} down`} disabled={config.slides.at(-1)?.id === selectedSlide.id} onClick={() => update(movePresentationSlide(config, selectedSlide.id, 1))}>↓</button>
              <button type="button" onClick={duplicateSlide} disabled={config.slides.length >= 20}>Duplicate</button>
              <button type="button" onClick={removeSlide} disabled={config.slides.length <= 1}>Remove</button>
            </div>
          ) : null}
        </aside>

        <section className="presentation-builder-preview" ref={previewRef} aria-label="Live presentation preview">
          <PresentationDocument
            model={model}
            showActions={false}
            includeDisabled
            scale={scale}
            selectedSlideId={selectedSlide?.id}
          />
        </section>

        <aside className="presentation-config-sidebar app-chrome" aria-label="Presentation configuration">
          <ControlGroup title="Presentation">
            <TextInput label="Deck title" value={config.title} onChange={(value) => patchDeck("title", value)} />
            <TextInput label="Subtitle" value={config.subtitle} onChange={(value) => patchDeck("subtitle", value)} />
            <LabeledSelect
              label="Default history"
              value={String(config.historicalPeriod)}
              onChange={(value) => patchDeck("historicalPeriod", Number(value) as PresentationHistoricalPeriod)}
              options={[3, 5, 10].map((period) => ({ id: String(period), label: `${period}Y${supportedDeckPeriods.includes(period as PresentationHistoricalPeriod) ? "" : " · limited"}` }))}
            />
            <LabeledSelect label="Default share basis" value={config.shareBasis} onChange={(value) => patchDeck("shareBasis", value as PresentationConfig["shareBasis"])} options={[{ id: "splitAdjusted", label: "Split Adjusted" }, { id: "asReported", label: "As Reported" }]} />
            <LabeledSelect label="Default DCF emphasis" value={config.valuationScenario} onChange={(value) => patchDeck("valuationScenario", value as PresentationConfig["valuationScenario"])} options={scenarioOptions(false)} />
            <Segmented label="Source detail" value={config.sourceDetail} options={[{ id: "compact", label: "Compact" }, { id: "detailed", label: "Detailed" }]} onChange={(value) => patchDeck("sourceDetail", value as PresentationConfig["sourceDetail"])} />
            <p className="presentation-control-note">Every exported slide retains source disclosure.</p>
          </ControlGroup>

          {selectedSlide ? (
            <ControlGroup title="Selected Slide">
              {selectedSlide.type !== "title" ? (
                <TextInput label="Slide title" value={selectedSlide.title} onChange={(value) => patchSlide({ title: value })} />
              ) : null}
              <Toggle label="Include in presentation" checked={selectedSlide.enabled} onChange={(enabled) => patchSlide({ enabled })} />
              {"historicalPeriod" in selectedSlide ? (
                <LabeledSelect
                  label="History"
                  value={String(selectedSlide.historicalPeriod)}
                  onChange={(value) => patchSlide({ historicalPeriod: value === "inherit" ? "inherit" : Number(value) as PresentationHistoricalPeriod } as Partial<PresentationSlideConfig>)}
                  options={[
                    { id: "inherit", label: `Use default (${config.historicalPeriod}Y)` },
                    ...[3, 5, 10].map((period) => ({ id: String(period), label: `${period}Y${supportedSlidePeriods.includes(period as PresentationHistoricalPeriod) ? "" : " · limited"}` })),
                  ]}
                />
              ) : null}
              <SlideMetricControls slide={selectedSlide} onToggle={toggleMetric} />
              <SlideChartControls slide={selectedSlide} onPatch={patchSlide} />
              <SlideValuationControls slide={selectedSlide} onPatch={patchSlide} />
              {selectedSlide.type === "shareCount" ? (
                <LabeledSelect label="Share basis" value={selectedSlide.shareBasis} onChange={(value) => patchSlide({ shareBasis: value } as Partial<PresentationSlideConfig>)} options={[{ id: "inherit", label: `Use default (${config.shareBasis === "splitAdjusted" ? "Split Adjusted" : "As Reported"})` }, { id: "splitAdjusted", label: "Split Adjusted" }, { id: "asReported", label: "As Reported" }]} />
              ) : null}
              {selectedSlide.type === "valuation" ? (
                <LabeledSelect label="DCF emphasis" value={selectedSlide.valuationScenario} onChange={(value) => patchSlide({ valuationScenario: value } as Partial<PresentationSlideConfig>)} options={scenarioOptions(true, config.valuationScenario)} />
              ) : null}
              {selectedSlide.type === "comparableCompanies" ? (
                <p className="presentation-control-note">
                  Uses the saved {ticker} peer set. <Link href={`/company/${ticker}/comps`}>Manage peers</Link>.
                </p>
              ) : null}
              {selectedModel?.warnings.length ? <div className="presentation-builder-notes"><h3>Issuer Notes</h3>{selectedModel.warnings.map((warning) => <p key={warning}>{warning}</p>)}</div> : null}
              {fit[selectedSlide.id]?.state === "overflow" ? <div className="presentation-builder-overflow" role="alert"><strong>This slide exceeds the 16:9 canvas.</strong><p>Remove a metric or chart. No content was removed or resized automatically.</p></div> : null}
              <button type="button" className="presentation-reset-button" onClick={() => update(resetPresentationSlide(config, selectedSlide.id))}>Reset Slide</button>
            </ControlGroup>
          ) : null}

          <button type="button" className="presentation-reset-button presentation-reset-deck" onClick={resetDeck}>Reset Presentation</button>
        </aside>
      </div>
    </div>
  );
}

function usePresentationScale(ref: React.RefObject<HTMLElement | null>): number {
  const [scale, setScale] = useState(0.65);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setScale(Math.min(1, Math.max(0.45, (element.clientWidth - 28) / 1280)));
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [ref]);
  return scale;
}

function usePresentationFit(
  ref: React.RefObject<HTMLElement | null>,
  model: ReturnType<typeof buildPresentationViewModel>,
): Record<string, SlideFitResult> {
  const [fit, setFit] = useState<Record<string, SlideFitResult>>({});
  useEffect(() => {
    const preview = ref.current;
    if (!preview) return;
    const slides = [...preview.querySelectorAll<HTMLElement>("[data-presentation-slide]")];
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next: Record<string, SlideFitResult> = {};
        slides.forEach((slide) => {
          const regions = [...slide.querySelectorAll<HTMLElement>("[data-slide-fit-region]")];
          const id = slide.dataset.slideId;
          if (!regions.length || !id) return;
          const results = regions.map((region) =>
            evaluateSlideFit(region.scrollWidth, region.scrollHeight, region.clientWidth, region.clientHeight),
          );
          const result = results.reduce((aggregate, item) => ({
            ...aggregate,
            state: aggregate.state === "overflow" || item.state === "overflow" ? "overflow" : "fits",
            overflowWidth: Math.max(aggregate.overflowWidth, item.overflowWidth),
            overflowHeight: Math.max(aggregate.overflowHeight, item.overflowHeight),
          }));
          slide.dataset.slideFit = result.state;
          next[id] = result;
        });
        setFit(next);
      });
    };
    const observer = new ResizeObserver(measure);
    slides.forEach((slide) => {
      slide.querySelectorAll<HTMLElement>("[data-slide-fit-region]").forEach((region) => observer.observe(region));
    });
    document.addEventListener("research-chart-ready", measure);
    measure();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener("research-chart-ready", measure);
    };
  }, [ref, model]);
  return fit;
}

function SlideMetricControls({ slide, onToggle }: { slide: PresentationSlideConfig; onToggle: (id: string) => void }) {
  if (!("selectedMetrics" in slide)) return null;
  const options = slide.type === "companyOverview" ? OVERVIEW_METRIC_OPTIONS
    : slide.type === "financialPerformance" ? FINANCIAL_METRIC_OPTIONS
      : slide.type === "profitability" ? PROFITABILITY_METRIC_OPTIONS
        : slide.type === "freeCashFlow" ? FCF_METRIC_OPTIONS
          : slide.type === "capitalAllocation" ? CAPITAL_ALLOCATION_METRIC_OPTIONS
            : slide.type === "shareCount" ? SHARE_COUNT_METRIC_OPTIONS
              : slide.type === "comparableCompanies" ? PRESENTATION_COMPS_METRIC_OPTIONS
                : PRESENTATION_VALUATION_METRIC_OPTIONS;
  const selected = slide.selectedMetrics as string[];
  return (
    <details className="presentation-choice-group" open>
      <summary><span>Metrics</span><span>{selected.length}/{options.length}</span></summary>
      <div>{options.map((option) => <label key={option.id}><input type="checkbox" checked={selected.includes(option.id)} onChange={() => onToggle(option.id)} /><span>{option.label}</span></label>)}</div>
    </details>
  );
}

function SlideValuationControls({
  slide,
  onPatch,
}: {
  slide: PresentationSlideConfig;
  onPatch: (patch: Partial<PresentationSlideConfig>) => void;
}) {
  if (slide.type === "valuationSummary") {
    return (
      <details className="presentation-choice-group" open>
        <summary><span>Methods</span><span>{slide.selectedMethods.length}/3</span></summary>
        <div>{PRESENTATION_VALUATION_SUMMARY_METHODS.map((method) => (
          <label key={method.id}>
            <input
              type="checkbox"
              checked={slide.selectedMethods.includes(method.id)}
              onChange={() => onPatch({
                selectedMethods: slide.selectedMethods.includes(method.id)
                  ? slide.selectedMethods.filter((id) => id !== method.id)
                  : [...slide.selectedMethods, method.id],
              } as Partial<PresentationSlideConfig>)}
            />
            <span>{method.label}</span>
          </label>
        ))}</div>
      </details>
    );
  }
  if (slide.type === "historicalValuation") {
    return (
      <>
        <LabeledSelect
          label="Historical metric"
          value={slide.metricId}
          options={PRESENTATION_HISTORICAL_VALUATION_OPTIONS.map(({ id, label }) => ({ id, label }))}
          onChange={(metricId) => onPatch({ metricId } as Partial<PresentationSlideConfig>)}
        />
        <LabeledSelect
          label="Valuation history"
          value={slide.valuationPeriod}
          options={[
            { id: "1Y", label: "1 Year" },
            { id: "3Y", label: "3 Years" },
            { id: "5Y", label: "5 Years" },
            { id: "max", label: "Maximum" },
          ]}
          onChange={(valuationPeriod) => onPatch({ valuationPeriod } as Partial<PresentationSlideConfig>)}
        />
      </>
    );
  }
  if (slide.type === "dcfSensitivity") {
    return (
      <>
        <LabeledSelect
          label="Scenario anchor"
          value={slide.scenarioId}
          options={[
            { id: "bear", label: "Bear" },
            { id: "base", label: "Base" },
            { id: "bull", label: "Bull" },
          ]}
          onChange={(scenarioId) => onPatch({ scenarioId } as Partial<PresentationSlideConfig>)}
        />
        <LabeledSelect
          label="Terminal method"
          value={slide.terminalMethod}
          options={[
            { id: "perpetuityGrowth", label: "WACC × Terminal Growth" },
            { id: "exitMultiple", label: "WACC × Exit EV / EBITDA" },
          ]}
          onChange={(terminalMethod) => onPatch({ terminalMethod } as Partial<PresentationSlideConfig>)}
        />
        <p className="presentation-control-note">Presentation output uses a fixed 5×5 grid for legibility.</p>
      </>
    );
  }
  return null;
}

function SlideChartControls({ slide, onPatch }: { slide: PresentationSlideConfig; onPatch: (patch: Partial<PresentationSlideConfig>) => void }) {
  const allowed = chartOptionsForSlide(slide.type);
  if (!allowed.length) return null;
  if (slide.type === "companyOverview") {
    return (
      <details className="presentation-choice-group" open>
        <summary><span>Charts</span><span>{slide.selectedCharts.length}/2</span></summary>
        <div>{allowed.map((chart) => <label key={chart.id}><input type="checkbox" checked={slide.selectedCharts.includes(chart.id)} disabled={!slide.selectedCharts.includes(chart.id) && slide.selectedCharts.length >= 2} onChange={() => onPatch({ selectedCharts: slide.selectedCharts.includes(chart.id) ? slide.selectedCharts.filter((id) => id !== chart.id) : [...slide.selectedCharts, chart.id] } as Partial<PresentationSlideConfig>)} /><span>{chart.label}</span></label>)}</div>
      </details>
    );
  }
  if (!("selectedChart" in slide)) return null;
  return <LabeledSelect label="Chart" value={slide.selectedChart} onChange={(value) => onPatch({ selectedChart: value } as Partial<PresentationSlideConfig>)} options={allowed.map(({ id, label }) => ({ id, label }))} />;
}

function chartOptionsForSlide(type: PresentationSlideType) {
  const ids: Record<PresentationSlideType, string[]> = {
    title: [],
    companyOverview: ["revenue", "revenueFcf", "financialPerformance", "margins"],
    financialPerformance: ["financialPerformance", "revenue", "revenueNetIncome", "revenueFcf"],
    profitability: ["margins"],
    freeCashFlow: ["freeCashFlow", "revenueFcf"],
    capitalAllocation: ["capitalAllocation"],
    shareCount: ["shareCount", "buybacksShares"],
    valuationSummary: [],
    comparableCompanies: [],
    historicalValuation: [],
    valuation: [],
    dcfSensitivity: [],
  };
  return PRESENTATION_CHART_OPTIONS.filter(({ id }) => ids[type].includes(id));
}

function slideTypeLabel(type: PresentationSlideType) {
  return PRESENTATION_SLIDE_TYPES.find(({ id }) => id === type)?.label ?? type;
}

function scenarioOptions(inherit: boolean, deckScenario?: PresentationConfig["valuationScenario"]) {
  return [
    ...(inherit ? [{ id: "inherit", label: `Use default (${deckScenario ?? "all"})` }] : []),
    { id: "all", label: "All Scenarios" },
    { id: "bear", label: "Bear" },
    { id: "base", label: "Base" },
    { id: "bull", label: "Bull" },
  ];
}

function ControlGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return <fieldset className="presentation-control-group"><legend>{title}</legend>{children}</fieldset>;
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <label className="presentation-toggle"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /><span>{label}</span></label>;
}

function Segmented({ label, value, options, onChange }: { label: string; value: string; options: Array<{ id: string; label: string }>; onChange: (value: string) => void }) {
  return <fieldset className="presentation-segmented"><legend className="sr-only">{label}</legend>{options.map((option) => <button key={option.id} type="button" aria-pressed={value === option.id} onClick={() => onChange(option.id)}>{option.label}</button>)}</fieldset>;
}

function TextInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="presentation-text-input"><span>{label}</span><input value={value} onChange={(event) => onChange(event.target.value)} /></label>;
}

function LabeledSelect({ label, value, options, onChange }: { label: string; value: string; options: Array<{ id: string; label: string }>; onChange: (value: string) => void }) {
  return <label className="presentation-select"><span>{label}</span><select value={value} onChange={(event) => onChange(event.target.value)}>{options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>;
}

function Status({ label, value, tone }: { label: string; value: string; tone: "ready" | "pending" | "warning" }) {
  return <span data-tone={tone}><span>{label}</span><strong>{value}</strong></span>;
}
