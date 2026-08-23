"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { CompsTable, formatCompsState, type OpenCompsDetail } from "@/components/comps/CompsTable";
import { ImpliedValuationPanel } from "@/components/comps/ImpliedValuationPanel";
import { PeerSearch } from "@/components/comps/PeerSearch";
import { ProvenanceScope } from "@/components/provenance/ProvenanceTable";
import {
  computeAllPeerStatistics,
  explainComparableMetric,
  mixedPeerGroupWarning,
} from "@/lib/comps/analysis";
import {
  addCompsPeer,
  defaultCompsConfig,
  moveCompsPeer,
  removeCompsPeer,
  type CompsConfig,
} from "@/lib/comps/config";
import {
  getCompsPreferenceSnapshot,
  getCompsServerSnapshot,
  saveCompsPreference,
  subscribeToCompsPreferences,
} from "@/lib/comps/preferences";
import {
  COMPS_METRICS,
  MAX_COMPS_PEERS,
  type ComparableCompany,
  type CompsMetricGroup,
  type CompsMetricId,
  type ImpliedValuationMetric,
  type PeerLoadFailure,
  type PeerLoadResponse,
} from "@/lib/comps/types";
import { formatDate } from "@/lib/format";

const GROUP_LABELS: Record<CompsMetricGroup, string> = {
  market: "Market",
  size: "Size",
  growth: "Growth",
  profitability: "Profitability",
  capitalStructure: "Capital Structure",
  valuation: "Valuation",
};

export function CompsWorkbench({ target }: { target: ComparableCompany }) {
  const subscribe = useCallback((onChange: () => void) => subscribeToCompsPreferences(onChange), []);
  const getSnapshot = useCallback(() => getCompsPreferenceSnapshot(target.ticker), [target.ticker]);
  const getServerSnapshot = useCallback(() => getCompsServerSnapshot(target.ticker), [target.ticker]);
  const config = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [peerRows, setPeerRows] = useState<ComparableCompany[]>([]);
  const [failures, setFailures] = useState<PeerLoadFailure[]>([]);
  const [loadStatus, setLoadStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [retry, setRetry] = useState(0);
  const [peerMessage, setPeerMessage] = useState<string | null>(null);
  const [detail, setDetail] = useState<OpenCompsDetail | null>(null);
  const peerSetKey = useMemo(() => [...config.peers].sort().join(","), [config.peers]);

  const update = (next: CompsConfig) => saveCompsPreference(target.ticker, next);

  useEffect(() => {
    if (!peerSetKey) {
      return;
    }
    const controller = new AbortController();
    const loadingTimer = window.setTimeout(() => {
      if (!controller.signal.aborted) setLoadStatus("loading");
    }, 0);
    void (async () => {
      try {
        const response = await fetch(`/api/comps?tickers=${encodeURIComponent(peerSetKey)}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Peer service returned ${response.status}.`);
        const payload = await response.json() as PeerLoadResponse;
        setPeerRows((current) => {
          const available = new Map(current.map((peer) => [peer.ticker, peer]));
          for (const peer of payload.peers) available.set(peer.ticker, peer);
          return [...available.values()].filter((peer) => peerSetKey.split(",").includes(peer.ticker));
        });
        setFailures(payload.failures);
        setLoadStatus("ready");
      } catch (error) {
        if (controller.signal.aborted) return;
        setFailures([{ ticker: "Peer group", reason: error instanceof Error ? error.message : "Peer data could not be loaded." }]);
        setLoadStatus("error");
      }
    })();
    return () => {
      window.clearTimeout(loadingTimer);
      controller.abort();
    };
  }, [peerSetKey, retry]);

  const peers = useMemo(() => {
    const byTicker = new Map(peerRows.map((peer) => [peer.ticker, peer]));
    return config.peers.flatMap((ticker) => {
      const peer = byTicker.get(ticker);
      return peer ? [peer] : [];
    });
  }, [config.peers, peerRows]);
  const statistics = useMemo(() => computeAllPeerStatistics(peers), [peers]);
  const mixedWarning = mixedPeerGroupWarning(target, peers);
  const visibleFailures = peerSetKey ? failures : [];
  const visibleLoadStatus = peerSetKey ? loadStatus : "idle";

  function addPeer(value: string) {
    const next = addCompsPeer(config, value, target.ticker);
    if (next === config) {
      setPeerMessage(config.peers.length >= MAX_COMPS_PEERS
        ? `Phase 6A supports up to ${MAX_COMPS_PEERS} peers.`
        : "Enter a valid, unselected ticker that differs from the target.");
      return;
    }
    setPeerMessage(null);
    update(next);
  }

  function toggleMetric(metricId: CompsMetricId) {
    update({
      ...config,
      selectedMetrics: config.selectedMetrics.includes(metricId)
        ? config.selectedMetrics.filter((id) => id !== metricId)
        : [...config.selectedMetrics, metricId],
    });
  }

  const groupedMetrics = Object.entries(GROUP_LABELS).map(([group, label]) => ({
    group: group as CompsMetricGroup,
    label,
    metrics: COMPS_METRICS.filter((metric) => metric.group === group),
  }));

  return (
    <div className="comps-workbench">
      <ProvenanceScope ticker={target.ticker} />
      <aside className="comps-controls" aria-label="Comparable-company controls">
        <div className="border-b border-border pb-3">
          <h2 className="text-[13px] font-semibold">Peer Group</h2>
          <p className="mt-1 text-[11px] leading-relaxed text-ink-faint">Manual selection. The target is never included in peer statistics.</p>
        </div>

        <div className="py-3">
          <PeerSearch
            excluded={[target.ticker, ...config.peers]}
            disabled={config.peers.length >= MAX_COMPS_PEERS}
            onAdd={addPeer}
          />
          {peerMessage && <p role="status" className="mt-1.5 text-[10.5px] text-warning">{peerMessage}</p>}
        </div>

        <ol className="space-y-1" aria-label="Selected peers">
          {config.peers.map((ticker, index) => (
            <li key={ticker} className="flex h-8 items-center border-b border-border/70 text-[12px]">
              <span className="min-w-0 flex-1 font-mono font-semibold">{ticker}</span>
              <button type="button" onClick={() => update(moveCompsPeer(config, ticker, -1))} disabled={index === 0} aria-label={`Move ${ticker} up`} className="comps-icon-button" title="Move up">↑</button>
              <button type="button" onClick={() => update(moveCompsPeer(config, ticker, 1))} disabled={index === config.peers.length - 1} aria-label={`Move ${ticker} down`} className="comps-icon-button" title="Move down">↓</button>
              <button type="button" onClick={() => update(removeCompsPeer(config, ticker))} aria-label={`Remove ${ticker}`} className="comps-icon-button" title="Remove">×</button>
            </li>
          ))}
          {!config.peers.length && <li className="py-2 text-[11px] text-ink-faint">No peers selected.</li>}
        </ol>

        <div className="mt-3 flex gap-2">
          <button type="button" onClick={() => update({ ...config, peers: [], impliedSource: { type: "statistic", statistic: "median" } })} disabled={!config.peers.length} className="comps-secondary-button">Reset Peers</button>
          <button type="button" onClick={() => update(defaultCompsConfig())} className="comps-secondary-button">Reset All</button>
        </div>

        <details className="mt-4 border-t border-border pt-3" open>
          <summary className="cursor-pointer text-[11px] font-semibold uppercase text-ink-faint">Table Metrics ({config.selectedMetrics.length})</summary>
          <div className="mt-2 space-y-3">
            {groupedMetrics.map(({ group, label, metrics }) => (
              <fieldset key={group}>
                <legend className="mb-1 text-[10px] font-semibold text-ink-muted">{label}</legend>
                <div className="space-y-1">
                  {metrics.map((metric) => (
                    <label key={metric.id} className="flex items-start gap-2 text-[11px] leading-4 text-ink-secondary">
                      <input type="checkbox" checked={config.selectedMetrics.includes(metric.id)} onChange={() => toggleMetric(metric.id)} className="mt-0.5 accent-accent" />
                      <span>{metric.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
        </details>
      </aside>

      <main className="min-w-0">
        <header className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[10px] font-semibold uppercase text-ink-faint">Comparable Companies</p>
            <h1 className="mt-0.5 text-[19px] font-semibold">{target.ticker} Trading Comps</h1>
            <p className="mt-1 text-[11px] text-ink-faint">
              Latest completed fiscal year: {target.fiscalPeriod ?? "unavailable"} ({formatDate(target.fiscalPeriodEnd ?? undefined)})
              {" · "}Market price as of {formatDate(target.marketPriceAsOf ?? undefined)}
            </p>
          </div>
          <p className="text-[10.5px] text-ink-faint">{peers.length}/{config.peers.length} peers available · limit {MAX_COMPS_PEERS}</p>
        </header>

        {(visibleLoadStatus === "loading" || visibleFailures.length > 0 || mixedWarning) && (
          <div className="mb-3 space-y-1 border-l-2 border-border-strong pl-3 text-[11px] text-ink-muted">
            {visibleLoadStatus === "loading" && <p role="status" aria-live="polite">Loading peer financials; available rows remain visible.</p>}
            {mixedWarning && <p>{mixedWarning}</p>}
            {visibleFailures.map((failure) => <p key={failure.ticker}><strong>{failure.ticker}:</strong> {failure.reason}</p>)}
            {visibleFailures.length > 0 && <button type="button" onClick={() => setRetry((value) => value + 1)} className="text-accent underline underline-offset-2">Retry unavailable peers</button>}
          </div>
        )}

        <CompsTable target={target} peers={peers} selectedMetrics={config.selectedMetrics} statistics={statistics} onOpenDetail={setDetail} />

        {detail && <MetricDetail detail={detail} onClose={() => setDetail(null)} />}

        <ImpliedValuationPanel
          target={target}
          peers={peers}
          statistics={statistics}
          metricId={config.impliedMetric}
          source={config.impliedSource}
          onMetricChange={(impliedMetric: ImpliedValuationMetric) => update({ ...config, impliedMetric })}
          onSourceChange={(impliedSource) => update({ ...config, impliedSource })}
        />

        <footer className="mt-4 border-t border-border pt-2 text-[10.5px] leading-relaxed text-ink-faint">
          Sources: SEC EDGAR/XBRL filings and market data. Accounting denominators use each issuer&apos;s latest completed fiscal year; prices use the displayed market observation date and are not point-in-time aligned to filings. Calculated multiples exclude missing, NM, N/A, and non-finite observations. Click source-enabled values to inspect filing provenance.
        </footer>
      </main>
    </div>
  );
}

function MetricDetail({ detail, onClose }: { detail: OpenCompsDetail; onClose: () => void }) {
  const explanation = explainComparableMetric(detail.company, detail.metric.id);
  const state = detail.company.values[detail.metric.id];
  return (
    <section role="dialog" aria-label={`${detail.company.ticker} ${detail.metric.label} details`} className="mt-3 border-y border-border bg-surface px-3 py-2.5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[12px] font-semibold">{detail.company.ticker} · {detail.metric.label}</h2>
          <p className="mt-0.5 text-[11px] text-ink-muted">{formatCompsState(state, detail.metric)} · {detail.metric.definition}</p>
        </div>
        <button type="button" onClick={onClose} className="comps-icon-button" aria-label="Close calculation details">×</button>
      </div>
      <dl className="mt-2 grid gap-x-5 gap-y-1 text-[10.5px] sm:grid-cols-2 lg:grid-cols-4">
        <DetailTerm label="Financial Period" value={detail.company.fiscalPeriod ?? "Unavailable"} />
        <DetailTerm label="Market Price As Of" value={formatDate(detail.company.marketPriceAsOf ?? undefined)} />
        <DetailTerm label="Canonical Source" value={detail.metric.canonicalSource} />
        <DetailTerm label="State" value={state.status === "notMeaningful" ? "NM" : state.status === "notApplicable" ? "N/A" : state.status} />
      </dl>
      {explanation.formula && (
        <div className="mt-2 border-t border-border pt-2 text-[10.5px]">
          <p><span className="font-semibold">Formula:</span> {explanation.formula}</p>
          <p className="mt-1 text-ink-muted">
            {explanation.components.map((component) => {
              const metric = COMPS_METRICS.find((candidate) => candidate.id === component.metricId)!;
              return `${metric.shortLabel}: ${formatCompsState(component.state, metric)}`;
            }).join(" · ")}
          </p>
        </div>
      )}
      {state.status !== "valid" && <p className="mt-2 text-[10.5px] text-warning">{state.reason}</p>}
    </section>
  );
}

function DetailTerm({ label, value }: { label: string; value: string }) {
  return <div><dt className="font-semibold uppercase text-ink-faint">{label}</dt><dd className="mt-0.5 text-ink-secondary">{value}</dd></div>;
}
