"use client";

import { useEffect, useMemo, useState } from "react";
import CopyTableButton from "@/app/components/CopyTableButton";

type Metrics = {
  revenue: number | null;
  grossProfit: number | null;
  ebitda: number | null;
  ebit: number | null;
  netIncome: number | null;
  operatingCashFlow: number | null;
  capex: number | null;
  freeCashFlow: number | null;
  epsDiluted: number | null;
  sharesOutstanding: number | null;
  cash: number | null;
  debt: number | null;
};

type Period = {
  fiscalYear: number;
  fiscalQuarter?: string;
  periodEnd: string | null;
  filed: string | null;
  form: string | null;
  derived: boolean;
  metrics: Metrics;
};

type FinancialsResponse = {
  symbol: string;
  name: string;
  annual: Period[];
  quarterly: Period[];
  ttm: Period | null;
  source: string;
};

type ErrorResponse = { error: string; message: string };

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

type MetricKey = keyof Metrics;
type Unit = "usd" | "usdPerShare" | "shares";

const METRICS: { key: MetricKey; label: string; unit: Unit }[] = [
  { key: "revenue", label: "Revenue", unit: "usd" },
  { key: "grossProfit", label: "Gross Profit", unit: "usd" },
  { key: "ebitda", label: "EBITDA", unit: "usd" },
  { key: "ebit", label: "EBIT", unit: "usd" },
  { key: "netIncome", label: "Net Income", unit: "usd" },
  { key: "freeCashFlow", label: "Free Cash Flow", unit: "usd" },
  { key: "operatingCashFlow", label: "Operating Cash Flow", unit: "usd" },
  { key: "epsDiluted", label: "EPS (Diluted)", unit: "usdPerShare" },
  { key: "sharesOutstanding", label: "Shares Outstanding", unit: "shares" },
  { key: "capex", label: "CapEx", unit: "usd" },
  { key: "cash", label: "Cash", unit: "usd" },
  { key: "debt", label: "Debt", unit: "usd" },
];

const MARGINS: { key: MetricKey; label: string }[] = [
  { key: "grossProfit", label: "Gross Margin" },
  { key: "ebitda", label: "EBITDA Margin" },
  { key: "ebit", label: "Operating Margin" },
  { key: "netIncome", label: "Net Margin" },
  { key: "freeCashFlow", label: "FCF Margin" },
];

const GROWTH: { key: MetricKey; label: string }[] = [
  { key: "revenue", label: "Revenue CAGR" },
  { key: "ebitda", label: "EBITDA CAGR" },
  { key: "epsDiluted", label: "EPS CAGR" },
  { key: "freeCashFlow", label: "FCF CAGR" },
];

type PeriodMode = "5Y" | "10Y" | "Quarterly" | "TTM";
const PERIOD_MODES: PeriodMode[] = ["5Y", "10Y", "Quarterly", "TTM"];

const usdCompact = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});
const usdFull = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
const perShare = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const sharesCompact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const percent1 = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });

function formatMetric(value: number | null | undefined, unit: Unit, full = false): string {
  if (value == null) return "—";
  if (unit === "usd") return full ? usdFull.format(value) : usdCompact.format(value);
  if (unit === "usdPerShare") return perShare.format(value);
  return sharesCompact.format(value);
}

function periodLabel(p: Period): string {
  return p.fiscalQuarter ? `${p.fiscalQuarter}'${String(p.fiscalYear).slice(-2)}` : `FY${p.fiscalYear}`;
}

function computeCagr(periods: Period[], key: MetricKey): number | null {
  if (periods.length < 2) return null;
  const first = periods[0];
  const last = periods[periods.length - 1];
  const startVal = first.metrics[key];
  const endVal = last.metrics[key];
  if (startVal == null || endVal == null || startVal <= 0) return null;
  const years = last.fiscalYear - first.fiscalYear;
  if (years <= 0) return null;
  return Math.pow(endVal / startVal, 1 / years) - 1;
}

export default function FinancialDashboard({ symbol }: { symbol: string }) {
  const [data, setData] = useState<FinancialsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [metric, setMetric] = useState<MetricKey>("revenue");
  const [periodMode, setPeriodMode] = useState<PeriodMode>("5Y");
  const [hovered, setHovered] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setData(null);

    fetch(`${API_BASE}/api/stocks/${symbol}/financials`)
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw body as ErrorResponse;
        return body as FinancialsResponse;
      })
      .then((body) => {
        if (!cancelled) setData(body);
      })
      .catch((err: ErrorResponse | Error) => {
        if (cancelled) return;
        setError("message" in err ? err.message : "Could not load financials.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [symbol]);

  const chartPeriods = useMemo(() => {
    if (!data) return [];
    if (periodMode === "5Y") return data.annual.slice(-5);
    if (periodMode === "10Y") return data.annual.slice(-10);
    if (periodMode === "Quarterly") return data.quarterly.slice(-12);
    return [];
  }, [data, periodMode]);

  const cagrPeriods = useMemo(() => {
    if (!data) return [];
    return periodMode === "10Y" ? data.annual : data.annual.slice(-6);
  }, [data, periodMode]);

  if (loading) {
    return (
      <div className="flex h-64 items-end gap-3">
        {[40, 65, 50, 80, 95].map((h, i) => (
          <div key={i} className="flex-1 animate-pulse rounded-t bg-surface-muted" style={{ height: `${h}%` }} />
        ))}
      </div>
    );
  }

  if (error) {
    return <div className="rounded-xl border border-border bg-surface px-6 py-8 text-sm text-muted">{error}</div>;
  }

  if (!data) return null;

  const activeMetric = METRICS.find((m) => m.key === metric)!;

  return (
    <div>
      {/* Metric selector */}
      <div className="mb-4 flex flex-wrap gap-2">
        {METRICS.map((m) => (
          <button
            key={m.key}
            onClick={() => setMetric(m.key)}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
              metric === m.key
                ? "border-accent bg-accent text-white"
                : "border-border text-muted hover:border-foreground/30 hover:text-foreground"
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Period selector */}
      <div className="mb-6 flex items-center justify-between">
        <div className="flex gap-2">
          {PERIOD_MODES.map((mode) => (
            <button
              key={mode}
              onClick={() => setPeriodMode(mode)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                periodMode === mode
                  ? "bg-surface-muted text-foreground"
                  : "text-muted hover:text-foreground"
              }`}
            >
              {mode}
            </button>
          ))}
        </div>
        {periodMode !== "TTM" && (
          <button
            onClick={() => setShowTable((v) => !v)}
            className="text-xs font-medium text-muted underline decoration-dotted underline-offset-4 transition hover:text-foreground"
          >
            {showTable ? "View as chart" : "View as table"}
          </button>
        )}
      </div>

      {periodMode === "TTM" ? (
        <TtmTile data={data} activeMetric={activeMetric} />
      ) : showTable ? (
        <PeriodTable periods={chartPeriods} activeMetric={activeMetric} />
      ) : (
        <BarChart
          periods={chartPeriods}
          activeMetric={activeMetric}
          hovered={hovered}
          setHovered={setHovered}
        />
      )}

      <MarginsPanel periods={periodMode === "TTM" ? (data.ttm ? [data.ttm] : []) : chartPeriods} />
      <GrowthPanel periods={cagrPeriods} />

      <p className="mt-6 text-xs text-muted">Source: {data.source}</p>
    </div>
  );
}

function TtmTile({
  data,
  activeMetric,
}: {
  data: FinancialsResponse;
  activeMetric: { key: MetricKey; label: string; unit: Unit };
}) {
  if (!data.ttm) {
    return (
      <div className="rounded-xl border border-border bg-surface px-6 py-8 text-sm text-muted">
        Not enough quarterly history to compute a trailing-twelve-month figure yet.
      </div>
    );
  }
  const value = data.ttm.metrics[activeMetric.key];
  return (
    <div className="rounded-xl border border-border bg-surface px-6 py-8">
      <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted">
        {activeMetric.label} &middot; Trailing Twelve Months
      </p>
      <p className="mt-2 text-4xl font-semibold text-foreground">
        {formatMetric(value, activeMetric.unit, true)}
      </p>
      <p className="mt-1 text-xs text-muted">Through {data.ttm.periodEnd}</p>
    </div>
  );
}

function BarChart({
  periods,
  activeMetric,
  hovered,
  setHovered,
}: {
  periods: Period[];
  activeMetric: { key: MetricKey; label: string; unit: Unit };
  hovered: number | null;
  setHovered: (i: number | null) => void;
}) {
  if (periods.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-surface px-6 py-8 text-sm text-muted">
        No data available for this period.
      </div>
    );
  }

  const values = periods.map((p) => p.metrics[activeMetric.key] ?? 0);
  const maxVal = Math.max(0, ...values);
  const minVal = Math.min(0, ...values);
  const span = maxVal - minVal || 1;
  const zeroPct = ((0 - minVal) / span) * 100;

  return (
    <div className="relative">
      <div className="pointer-events-none absolute inset-0 flex flex-col justify-between pb-8">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-px w-full bg-border/60" />
        ))}
      </div>

      <div className="relative flex h-64 gap-3 sm:gap-4">
        {periods.map((p, i) => {
          const value = p.metrics[activeMetric.key];
          const heightPct = value == null ? 0 : (Math.abs(value) / span) * 100;
          const bottomPct = value != null && value < 0 ? zeroPct - heightPct : zeroPct;
          return (
            <div
              key={`${p.fiscalYear}-${p.fiscalQuarter ?? ""}`}
              className="relative flex h-full flex-1 flex-col items-center"
              onMouseEnter={() => setHovered(i)}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered(i)}
              onBlur={() => setHovered(null)}
              tabIndex={0}
              role="img"
              aria-label={`${periodLabel(p)}: ${formatMetric(value, activeMetric.unit, true)}`}
            >
              {hovered === i && (
                <div
                  className="absolute z-10 w-max max-w-[12rem] -translate-x-1/2 rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-lg shadow-black/20"
                  style={{ left: "50%", bottom: `calc(${bottomPct}% + ${heightPct}% + 0.5rem)` }}
                >
                  <p className="font-semibold text-foreground">
                    {formatMetric(value, activeMetric.unit, true)}
                  </p>
                  <p className="mt-0.5 text-muted">
                    {periodLabel(p)}
                    {p.derived ? " · derived" : ""}
                  </p>
                </div>
              )}

              <span
                className="absolute w-max -translate-x-1/2 text-xs font-medium text-foreground"
                style={{
                  left: "50%",
                  bottom: `calc(${value != null && value < 0 ? zeroPct - heightPct - 1.25 : zeroPct + heightPct}% + 0.25rem)`,
                }}
              >
                {formatMetric(value, activeMetric.unit)}
              </span>

              <div
                className="absolute w-full max-w-10 rounded-[4px] transition-colors"
                style={{
                  left: "50%",
                  transform: "translateX(-50%)",
                  bottom: `${bottomPct}%`,
                  height: `${Math.max(heightPct, value == null ? 0 : 1)}%`,
                  backgroundColor: hovered === i ? "var(--accent-hover)" : "var(--accent)",
                }}
              />
            </div>
          );
        })}
      </div>

      <div className="mt-3 flex gap-3 border-t border-border pt-3 sm:gap-4">
        {periods.map((p) => (
          <div key={`${p.fiscalYear}-${p.fiscalQuarter ?? ""}`} className="flex-1 text-center">
            <span className="text-xs text-muted">{periodLabel(p)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function PeriodTable({
  periods,
  activeMetric,
}: {
  periods: Period[];
  activeMetric: { key: MetricKey; label: string; unit: Unit };
}) {
  const rows: (string | number)[][] = [
    ["Period", activeMetric.label, "Period End", "Filed", "Form"],
    ...periods.map((p) => [
      periodLabel(p),
      formatMetric(p.metrics[activeMetric.key], activeMetric.unit, true),
      p.periodEnd ?? "",
      p.filed ?? "",
      p.derived ? `${p.form} (derived)` : p.form ?? "",
    ]),
  ];

  return (
    <div>
      <div className="mb-2 flex justify-end">
        <CopyTableButton rows={rows} />
      </div>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
            <th className="py-2 font-medium">Period</th>
            <th className="py-2 font-medium">{activeMetric.label}</th>
            <th className="py-2 font-medium">Period End</th>
            <th className="py-2 font-medium">Filed</th>
            <th className="py-2 font-medium">Form</th>
          </tr>
        </thead>
        <tbody>
          {periods.map((p) => (
            <tr key={`${p.fiscalYear}-${p.fiscalQuarter ?? ""}`} className="border-b border-border/60">
              <td className="py-2.5 tabular-nums text-foreground">{periodLabel(p)}</td>
              <td className="py-2.5 tabular-nums text-foreground">
                {formatMetric(p.metrics[activeMetric.key], activeMetric.unit, true)}
              </td>
              <td className="py-2.5 tabular-nums text-muted">{p.periodEnd}</td>
              <td className="py-2.5 tabular-nums text-muted">{p.filed}</td>
              <td className="py-2.5 text-muted">{p.derived ? `${p.form} (derived)` : p.form}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MarginsPanel({ periods }: { periods: Period[] }) {
  if (periods.length === 0) return null;

  const marginRows = MARGINS.map((m) => {
    const values = periods.map((p) => {
      const revenue = p.metrics.revenue;
      const numerator = p.metrics[m.key];
      const marginValue = revenue && numerator != null ? numerator / revenue : null;
      return marginValue != null ? percent1.format(marginValue) : "—";
    });
    return [m.label, ...values];
  });
  const rows: (string | number)[][] = [["", ...periods.map(periodLabel)], ...marginRows];

  return (
    <div className="mt-10 border-t border-border pt-6">
      <div className="mb-4 flex items-center justify-between">
        <p className="text-xs font-medium uppercase tracking-[0.16em] text-muted">Margins</p>
        <CopyTableButton rows={rows} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px] border-collapse text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-muted">
              <th className="py-1.5 pr-4 font-medium">&nbsp;</th>
              {periods.map((p) => (
                <th key={`${p.fiscalYear}-${p.fiscalQuarter ?? ""}`} className="py-1.5 pr-4 font-medium">
                  {periodLabel(p)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {MARGINS.map((m) => (
              <tr key={m.key} className="border-t border-border/60">
                <td className="py-2 pr-4 text-muted">{m.label}</td>
                {periods.map((p) => {
                  const revenue = p.metrics.revenue;
                  const numerator = p.metrics[m.key];
                  const marginValue = revenue && numerator != null ? numerator / revenue : null;
                  return (
                    <td key={`${p.fiscalYear}-${p.fiscalQuarter ?? ""}`} className="py-2 pr-4 tabular-nums text-foreground">
                      {marginValue != null ? percent1.format(marginValue) : "—"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function GrowthPanel({ periods }: { periods: Period[] }) {
  if (periods.length < 2) return null;
  const first = periods[0];
  const last = periods[periods.length - 1];

  return (
    <div className="mt-10 border-t border-border pt-6">
      <p className="mb-4 text-xs font-medium uppercase tracking-[0.16em] text-muted">
        Growth &middot; FY{first.fiscalYear}–FY{last.fiscalYear}
      </p>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {GROWTH.map((g) => {
          const cagr = computeCagr(periods, g.key);
          return (
            <div key={g.key} className="rounded-xl border border-border bg-surface px-4 py-3">
              <p className="text-xs text-muted">{g.label}</p>
              <p className="mt-1 text-xl font-semibold text-foreground">
                {cagr != null ? percent1.format(cagr) : "—"}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
