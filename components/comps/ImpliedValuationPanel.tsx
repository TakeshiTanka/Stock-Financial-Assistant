"use client";

import {
  calculateImpliedValuation,
  targetPremiumDiscount,
} from "@/lib/comps/analysis";
import {
  COMPS_METRIC_BY_ID,
  IMPLIED_VALUATION_METRICS,
  type ComparableCompany,
  type CompsMetricId,
  type ImpliedMultipleSource,
  type ImpliedValuationMetric,
  type PeerStatistics,
} from "@/lib/comps/types";
import { formatCurrency, formatMetric, formatPercent, formatPrice } from "@/lib/format";

const RANGE_SOURCES = ["low", "median", "mean", "high"] as const;

function sourceValue(source: ImpliedMultipleSource): string {
  return source.type === "peer" ? `peer:${source.ticker}` : `statistic:${source.statistic}`;
}

function parseSource(value: string): ImpliedMultipleSource {
  const [type, selection] = value.split(":");
  return type === "peer"
    ? { type: "peer", ticker: selection }
    : { type: "statistic", statistic: selection as "low" | "median" | "mean" | "high" };
}

export function ImpliedValuationPanel({
  target,
  peers,
  statistics,
  metricId,
  source,
  onMetricChange,
  onSourceChange,
}: {
  target: ComparableCompany;
  peers: readonly ComparableCompany[];
  statistics: Record<CompsMetricId, PeerStatistics>;
  metricId: ImpliedValuationMetric;
  source: ImpliedMultipleSource;
  onMetricChange: (metric: ImpliedValuationMetric) => void;
  onSourceChange: (source: ImpliedMultipleSource) => void;
}) {
  const result = calculateImpliedValuation({
    target,
    peers,
    metricId,
    source,
    statistics: statistics[metricId],
  });
  const range = RANGE_SOURCES.map((statistic) => ({
    statistic,
    result: calculateImpliedValuation({
      target,
      peers,
      metricId,
      source: { type: "statistic", statistic },
      statistics: statistics[metricId],
    }),
  }));
  const definition = COMPS_METRIC_BY_ID.get(metricId)!;
  const premium = targetPremiumDiscount(target, statistics[metricId]);

  return (
    <section className="comps-analysis-section" aria-labelledby="implied-valuation-heading">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-2">
        <div>
          <h2 id="implied-valuation-heading" className="text-[14px] font-semibold">Implied Valuation</h2>
          <p className="mt-0.5 text-[11px] text-ink-faint">Peer evidence only. No recommendation is generated.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="text-[10px] font-semibold uppercase text-ink-faint">
            Multiple
            <select
              value={metricId}
              onChange={(event) => onMetricChange(event.target.value as ImpliedValuationMetric)}
              className="mt-1 block rounded border border-border bg-surface px-2 py-1.5 text-[12px] font-normal normal-case text-ink outline-none focus:border-accent"
            >
              {IMPLIED_VALUATION_METRICS.map((id) => (
                <option key={id} value={id}>{COMPS_METRIC_BY_ID.get(id)!.shortLabel}</option>
              ))}
            </select>
          </label>
          <label className="text-[10px] font-semibold uppercase text-ink-faint">
            Source
            <select
              value={sourceValue(source)}
              onChange={(event) => onSourceChange(parseSource(event.target.value))}
              className="mt-1 block rounded border border-border bg-surface px-2 py-1.5 text-[12px] font-normal normal-case text-ink outline-none focus:border-accent"
            >
              {RANGE_SOURCES.map((statistic) => (
                <option key={statistic} value={`statistic:${statistic}`}>Peer {statistic}</option>
              ))}
              {peers.map((peer) => <option key={peer.ticker} value={`peer:${peer.ticker}`}>{peer.ticker}</option>)}
            </select>
          </label>
        </div>
      </div>

      {result.status !== "valid" ? (
        <p role="status" className="py-5 text-[12px] text-ink-muted">
          Implied valuation unavailable: {result.reason}
        </p>
      ) : (
        <div className="grid gap-5 py-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(300px,0.8fr)]">
          <dl className="comps-implied-grid">
            <Metric label="Current Price" value={formatPrice(result.currentPrice)} />
            <Metric label="Selected Multiple" value={formatMetric(result.selectedMultiple, "multiple")} />
            <Metric label="Target Denominator" value={formatCurrency(result.targetDenominator, 1)} />
            {result.impliedEnterpriseValue !== null && <Metric label="Implied EV" value={formatCurrency(result.impliedEnterpriseValue, 1)} />}
            <Metric label="Implied Equity Value" value={formatCurrency(result.impliedEquityValue, 1)} />
            <Metric label="Implied Share Price" value={formatPrice(result.impliedSharePrice)} emphasis />
            <Metric label="Upside / (Downside)" value={formatPercent(result.upsideDownside)} tone={result.upsideDownside} />
            <Metric label="Premium / (Discount) to Peer Median" value={formatPercent(premium)} tone={premium} />
          </dl>
          <div>
            <h3 className="text-[10px] font-semibold uppercase text-ink-faint">Peer Range</h3>
            <table className="mt-1.5 w-full border-collapse text-[11px]">
              <thead>
                <tr className="border-b border-border text-left text-ink-faint">
                  <th className="py-1 font-medium">Method</th>
                  <th className="py-1 text-right font-medium">Multiple</th>
                  <th className="py-1 text-right font-medium">Share Price</th>
                </tr>
              </thead>
              <tbody>
                {range.map(({ statistic, result: outcome }) => (
                  <tr key={statistic} className="border-b border-border/70">
                    <th scope="row" className="py-1.5 text-left font-medium capitalize">{statistic}</th>
                    <td className="tabular py-1.5 text-right">{formatMetric(outcome.selectedMultiple, "multiple")}</td>
                    <td className="tabular py-1.5 text-right">{formatPrice(outcome.impliedSharePrice)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-[10.5px] leading-relaxed text-ink-faint">
              {definition.shortLabel} uses {target.fiscalPeriod ? `FY${target.fiscalPeriod.replace(/^FY/, "")}` : "latest fiscal-year"} financials.
              Enterprise multiples bridge through canonical net debt and noncontrolling interests; equity values use split-adjusted diluted weighted-average shares.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}

function Metric({
  label,
  value,
  emphasis,
  tone,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
  tone?: number | null;
}) {
  return (
    <div className="border-b border-border/70 pb-1.5">
      <dt className="text-[9.5px] font-semibold uppercase text-ink-faint">{label}</dt>
      <dd className={`tabular mt-0.5 ${emphasis ? "text-[18px] font-semibold" : "text-[13px] font-medium"} ${tone === null || tone === undefined ? "" : tone >= 0 ? "text-positive" : "text-negative"}`}>{value}</dd>
    </div>
  );
}
