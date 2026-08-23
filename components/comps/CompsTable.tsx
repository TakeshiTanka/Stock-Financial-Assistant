"use client";

import { cellAttrs } from "@/components/provenance/ProvenanceTable";
import {
  COMPS_METRICS,
  type ComparableCompany,
  type CompsMetricDefinition,
  type CompsMetricId,
  type CompsValueState,
  type PeerStatistics,
} from "@/lib/comps/types";
import { formatCompact, formatCurrency, formatMetric, formatPercent, formatPrice } from "@/lib/format";

export interface OpenCompsDetail {
  company: ComparableCompany;
  metric: CompsMetricDefinition;
}

const GROUP_LABELS: Record<CompsMetricDefinition["group"], string> = {
  market: "Market Data",
  size: "Financial Performance",
  growth: "Growth",
  profitability: "Profitability",
  capitalStructure: "Capital Structure",
  valuation: "Valuation",
};

const ITEM_KEYS = new Map<CompsMetricId, string>([
  ["revenue", "revenue"],
  ["ebit", "operatingIncome"],
  ["netIncome", "netIncome"],
  ["dilutedEps", "epsDiluted"],
  ["dilutedShares", "sharesDiluted"],
]);

const METRIC_KEYS = new Map<CompsMetricId, string>([
  ["ebitda", "ebitda"],
  ["freeCashFlow", "freeCashFlow"],
  ["revenueGrowth", "revenueGrowth"],
  ["ebitdaGrowth", "ebitdaGrowth"],
  ["epsGrowth", "epsGrowth"],
  ["freeCashFlowGrowth", "fcfGrowth"],
  ["grossMargin", "grossMargin"],
  ["ebitdaMargin", "ebitdaMargin"],
  ["operatingMargin", "operatingMargin"],
  ["freeCashFlowMargin", "fcfMargin"],
  ["roic", "roic"],
  ["netDebt", "netDebt"],
  ["netDebtToEbitda", "netDebtToEbitda"],
]);

export function formatCompsState(state: CompsValueState, metric: CompsMetricDefinition): string {
  if (state.status === "missing") return "—";
  if (state.status === "notMeaningful") return "NM";
  if (state.status === "notApplicable") return "N/A";
  switch (metric.format) {
    case "price": return formatPrice(state.value);
    case "currency": return formatCurrency(state.value, 1);
    case "shares": return formatCompact(state.value, 1);
    case "percent": return formatPercent(state.value);
    case "multiple": return formatMetric(state.value, "multiple");
  }
}

function selectedDefinitions(selected: readonly CompsMetricId[]): CompsMetricDefinition[] {
  const ids = new Set(selected);
  return COMPS_METRICS.filter((metric) => ids.has(metric.id));
}

function groupRuns(metrics: readonly CompsMetricDefinition[]) {
  const runs: Array<{ group: CompsMetricDefinition["group"]; count: number }> = [];
  for (const metric of metrics) {
    const current = runs.at(-1);
    if (current?.group === metric.group) current.count += 1;
    else runs.push({ group: metric.group, count: 1 });
  }
  return runs;
}

function sourceIdentity(metricId: CompsMetricId): { key: string; kind: "item" | "metric" } | null {
  const item = ITEM_KEYS.get(metricId);
  if (item) return { key: item, kind: "item" };
  const metric = METRIC_KEYS.get(metricId);
  return metric ? { key: metric, kind: "metric" } : null;
}

function CompanyValueCell({
  company,
  metric,
  onOpenDetail,
}: {
  company: ComparableCompany;
  metric: CompsMetricDefinition;
  onOpenDetail: (detail: OpenCompsDetail) => void;
}) {
  const state = company.values[metric.id];
  const source = sourceIdentity(metric.id);
  const display = formatCompsState(state, metric);
  const title = state.status === "valid" ? metric.definition : state.reason;
  if (source && company.fiscalPeriod && state.status !== "notApplicable") {
    return (
      <td
        {...cellAttrs(source.key, source.kind, company.fiscalPeriod, company.ticker)}
        tabIndex={0}
        role="button"
        aria-label={`${company.ticker} ${metric.label}: ${display}. Show source.`}
        title={title}
        className="pv-cell comps-value-cell tabular"
      >
        {display}
      </td>
    );
  }
  return (
    <td className="comps-value-cell tabular" title={title}>
      <button
        type="button"
        onClick={() => onOpenDetail({ company, metric })}
        className="w-full text-right outline-none focus-visible:ring-2 focus-visible:ring-accent"
        aria-label={`${company.ticker} ${metric.label}: ${display}. Show calculation details.`}
      >
        {display}
      </button>
    </td>
  );
}

function StatisticCell({
  statistic,
  metric,
  value,
}: {
  statistic: PeerStatistics;
  metric: CompsMetricDefinition;
  value: number | null;
}) {
  const state: CompsValueState = value === null
    ? { status: "missing", reason: "At least two valid peer observations are required." }
    : { status: "valid", value };
  return (
    <td
      className="comps-value-cell tabular text-ink-muted"
      title={`${statistic.observationCount} valid observation${statistic.observationCount === 1 ? "" : "s"}; ${statistic.quality} evidence`}
    >
      {formatCompsState(state, metric)}
    </td>
  );
}

export function CompsTable({
  target,
  peers,
  selectedMetrics,
  statistics,
  onOpenDetail,
}: {
  target: ComparableCompany;
  peers: readonly ComparableCompany[];
  selectedMetrics: readonly CompsMetricId[];
  statistics: Record<CompsMetricId, PeerStatistics>;
  onOpenDetail: (detail: OpenCompsDetail) => void;
}) {
  const metrics = selectedDefinitions(selectedMetrics);
  const statisticsRows = [
    { label: "Peer Low", field: "low" as const },
    { label: "Peer Median", field: "median" as const },
    { label: "Peer Mean", field: "mean" as const },
    { label: "Peer High", field: "high" as const },
  ];

  if (!metrics.length) {
    return <p className="border-y border-border py-8 text-center text-[13px] text-ink-muted">Select at least one table metric.</p>;
  }

  return (
    <div className="comps-table-scroll" tabIndex={0} role="region" aria-label="Comparable companies table" aria-describedby="comps-table-note">
      <table className="comps-table">
        <caption className="sr-only">Trading comparables for {target.ticker}; target excluded from peer statistics.</caption>
        <thead>
          <tr className="comps-group-row">
            <th scope="col" rowSpan={2} className="comps-company-column">Company</th>
            {groupRuns(metrics).map((run) => (
              <th key={run.group} scope="colgroup" colSpan={run.count}>{GROUP_LABELS[run.group]}</th>
            ))}
          </tr>
          <tr>
            {metrics.map((metric) => (
              <th key={metric.id} scope="col" title={metric.definition}>{metric.shortLabel}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[target, ...peers].map((company, index) => (
            <tr key={company.ticker} className={index === 0 ? "comps-target-row" : undefined}>
              <th scope="row" className="comps-company-column">
                <span className="block font-mono text-[12px] font-semibold">{company.ticker}</span>
                <span className="block max-w-40 truncate text-[10px] font-normal text-ink-faint">{company.companyName}</span>
                <span className="block text-[9px] font-normal text-ink-faint">
                  {company.fiscalPeriod ? `FY${company.fiscalPeriod.replace(/^FY/, "")}` : "FY unavailable"}
                </span>
                {index === 0 && <span className="comps-target-label">Target</span>}
              </th>
              {metrics.map((metric) => (
                <CompanyValueCell key={metric.id} company={company} metric={metric} onOpenDetail={onOpenDetail} />
              ))}
            </tr>
          ))}
          {peers.length > 0 && statisticsRows.map((row) => (
            <tr key={row.label} className="comps-stat-row">
              <th scope="row" className="comps-company-column">{row.label}</th>
              {metrics.map((metric) => (
                <StatisticCell
                  key={metric.id}
                  statistic={statistics[metric.id]}
                  metric={metric}
                  value={statistics[metric.id][row.field]}
                />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p id="comps-table-note" className="sr-only">Use horizontal scrolling on narrow screens. Every source-enabled financial cell is keyboard focusable.</p>
    </div>
  );
}
