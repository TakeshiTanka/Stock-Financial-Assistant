"use client";

import { useEffect, useMemo, useState } from "react";
import { StaticChart } from "@/components/charts/StaticChart";
import { ProvenanceScope, cellAttrs } from "@/components/provenance/ProvenanceTable";
import { COMPS_METRIC_BY_ID, type CompsValueState } from "@/lib/comps/types";
import { formatCompact, formatCurrency, formatDate, formatMetric, formatPercent, formatPrice } from "@/lib/format";
import {
  computeHistoricalSeriesStatistics,
  historicalSeriesState,
  observationsForPeriod,
} from "@/lib/historical-valuation/engine";
import {
  HISTORICAL_METRIC_DEFINITION_BY_ID,
  type HistoricalValuationMetricId,
  type HistoricalValuationObservation,
  type HistoricalValuationPeriod,
  type HistoricalValuationViewModel,
} from "@/lib/historical-valuation/types";

const PERIODS: Array<{ id: HistoricalValuationPeriod; label: string }> = [
  { id: "1Y", label: "1Y" },
  { id: "3Y", label: "3Y" },
  { id: "5Y", label: "5Y" },
  { id: "max", label: "Max" },
];

function formatState(state: CompsValueState, metricId: HistoricalValuationMetricId): string {
  if (state.status === "missing") return "—";
  if (state.status === "notMeaningful") return "NM";
  if (state.status === "notApplicable") return "N/A";
  const metric = COMPS_METRIC_BY_ID.get(metricId)!;
  return formatMetric(state.value, metric.format === "percent" ? "percent" : "multiple");
}

function formatStatistic(value: number | null, metricId: HistoricalValuationMetricId): string {
  if (value === null) return "—";
  const metric = COMPS_METRIC_BY_ID.get(metricId)!;
  return formatMetric(value, metric.format === "percent" ? "percent" : "multiple");
}

function ordinalPercentile(value: number | null): string {
  if (value === null) return "—";
  const rounded = Math.max(0, Math.min(100, Math.round(value)));
  const mod100 = rounded % 100;
  const suffix = mod100 >= 11 && mod100 <= 13
    ? "th"
    : rounded % 10 === 1
      ? "st"
      : rounded % 10 === 2
        ? "nd"
        : rounded % 10 === 3
          ? "rd"
          : "th";
  return `${rounded}${suffix}`;
}

function chartLabel(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });
}

export function HistoricalValuationWorkbench({ data }: { data: HistoricalValuationViewModel }) {
  const defaultMetric = data.availableMetrics.includes("priceToEarnings")
    ? "priceToEarnings"
    : data.availableMetrics[0] ?? "priceToEarnings";
  const [metricId, setMetricId] = useState<HistoricalValuationMetricId>(defaultMetric);
  const [period, setPeriod] = useState<HistoricalValuationPeriod>("5Y");
  const [selectedDate, setSelectedDate] = useState(data.series.at(-1)?.marketDate ?? "");
  const [selected, setSelected] = useState<HistoricalValuationObservation | null>(data.latestObservation);
  const [pointStatus, setPointStatus] = useState<"ready" | "loading" | "error">(
    data.latestObservation ? "ready" : "error",
  );
  const selectedObservations = useMemo(
    () => observationsForPeriod(data.series, period),
    [data.series, period],
  );
  const statistics = useMemo(
    () => computeHistoricalSeriesStatistics(data.series, metricId, period),
    [data.series, metricId, period],
  );
  const metric = COMPS_METRIC_BY_ID.get(metricId)!;
  const chartValues = selectedObservations.map((observation) => {
    const state = historicalSeriesState(observation, metricId);
    return state.status === "valid" ? state.value : null;
  });

  function selectPoint(date: string) {
    setSelectedDate(date);
    if (date === data.latestObservation?.marketDate) {
      setSelected(data.latestObservation);
      setPointStatus("ready");
    }
  }

  useEffect(() => {
    if (selectedDate === data.latestObservation?.marketDate) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSelected(null);
      setPointStatus("loading");
    }, 0);
    void fetch(
      `/api/historical-valuation?ticker=${encodeURIComponent(data.ticker)}&date=${encodeURIComponent(selectedDate)}`,
      { signal: controller.signal },
    )
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.json() as Promise<{ observation: HistoricalValuationObservation }>;
      })
      .then(({ observation }) => {
        setSelected(observation);
        setPointStatus("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setPointStatus("error");
      });
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [data.latestObservation, data.ticker, selectedDate]);

  if (!data.series.length || !data.availableMetrics.length) {
    return (
      <section className="historical-empty" aria-labelledby="history-empty-heading">
        <h1 id="history-empty-heading">Historical Valuation Unavailable</h1>
        <p>Reliable market-price history and filing-dated financial observations are required. Missing inputs remain unavailable rather than being estimated.</p>
      </section>
    );
  }

  return (
    <div className="historical-valuation-workbench">
      <ProvenanceScope ticker={data.ticker} />
      <header className="historical-header">
        <div>
          <p className="historical-eyebrow">Historical Valuation</p>
          <h1>{data.companyName} <span>{data.ticker}</span></h1>
          <p>{data.classificationLabel} · Month-end observations · Latest actual close included</p>
        </div>
        <dl aria-label="Current historical valuation context">
          <div><dt>Current</dt><dd>{formatState(statistics.current, metricId)}</dd></div>
          <div><dt>{period} Median</dt><dd>{formatStatistic(statistics.median, metricId)}</dd></div>
          <div><dt>Percentile</dt><dd>{ordinalPercentile(statistics.currentPercentile)}</dd></div>
          <div><dt>Premium / (Discount)</dt><dd>{formatPercent(statistics.premiumDiscount)}</dd></div>
        </dl>
      </header>

      <div className="historical-control-bar">
        <fieldset>
          <legend>Valuation Metric</legend>
          <div className="historical-segmented historical-metric-selector">
            {data.availableMetrics.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={metricId === id}
                onClick={() => setMetricId(id)}
              >
                {COMPS_METRIC_BY_ID.get(id)?.shortLabel ?? id}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>History Period</legend>
          <div className="historical-segmented historical-period-selector">
            {PERIODS.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={period === option.id}
                onClick={() => setPeriod(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </fieldset>
      </div>

      <div className="historical-analysis-grid">
        <section aria-labelledby="historical-chart-heading" className="historical-chart-panel">
          <div className="historical-section-heading">
            <div>
              <h2 id="historical-chart-heading">{metric.label}</h2>
              <p>{statistics.observationCount} valid observations in the selected period. Gaps are missing, NM, or N/A values.</p>
            </div>
            {!statistics.sufficient && <span role="status">Insufficient valid history</span>}
          </div>
          <StaticChart
            categories={selectedObservations.map((observation) => chartLabel(observation.marketDate))}
            series={[{
              name: metric.shortLabel,
              values: chartValues,
              unit: metric.format === "percent" ? "percent" : "ratio",
            }]}
            kind="line"
            height={330}
            labelEndpoints
            ariaLabel={`${data.ticker} ${metric.label} historical line chart for ${period}. Gaps represent unavailable or not meaningful observations.`}
          />
        </section>

        <section aria-labelledby="historical-statistics-heading" className="historical-statistics-panel">
          <div className="historical-section-heading">
            <div>
              <h2 id="historical-statistics-heading">Historical Statistics</h2>
              <p>Only valid finite observations participate.</p>
            </div>
          </div>
          <table>
            <caption className="sr-only">{metric.label} statistics for {period}</caption>
            <tbody>
              <StatisticRow label="Current" value={formatState(statistics.current, metricId)} strong />
              <StatisticRow label="Low" value={formatStatistic(statistics.low, metricId)} />
              <StatisticRow label="25th Percentile" value={formatStatistic(statistics.percentile25, metricId)} />
              <StatisticRow label="Median" value={formatStatistic(statistics.median, metricId)} strong />
              <StatisticRow label="Mean" value={formatStatistic(statistics.mean, metricId)} />
              <StatisticRow label="75th Percentile" value={formatStatistic(statistics.percentile75, metricId)} />
              <StatisticRow label="High" value={formatStatistic(statistics.high, metricId)} />
              <StatisticRow label="Current Percentile" value={ordinalPercentile(statistics.currentPercentile)} />
              <StatisticRow label="Premium / (Discount)" value={formatPercent(statistics.premiumDiscount)} />
            </tbody>
          </table>
          <p className="historical-stat-note">
            Minimum evidence: 6 valid observations. Current is the latest observed market date, not a recommendation.
          </p>
        </section>
      </div>

      <PointInspection
        data={data}
        observation={selected}
        status={pointStatus}
        metricId={metricId}
        selectedDate={selectedDate}
        onDateChange={selectPoint}
      />

      <details className="historical-methodology">
        <summary>Point-in-Time Methodology</summary>
        <div>
          <p><strong>Market:</strong> last actual trading close in each calendar month; the latest observed close is also included. Missing months are skipped and future prices are never substituted.</p>
          <p><strong>Financial denominator:</strong> latest completed fiscal year whose 10-K was filed by the market date. This phase uses annual values, not pseudo-TTM or forward estimates.</p>
          <p><strong>Balance sheet:</strong> latest eligible filed snapshot carried forward without interpolation. Debt may carry from an older eligible filing and retains its own date.</p>
          <p><strong>Shares and splits:</strong> period-end shares are preferred; diluted weighted-average shares are the explicit fallback. Shares and EPS are restated to the same split-adjusted basis as provider prices.</p>
        </div>
      </details>

      <footer className="historical-source-footer">
        Sources: SEC EDGAR/XBRL filings and {data.priceSource}. Calculated multiples use the Phase 6A canonical multiple engine. Historical accounting inputs are admitted only on or after their filing date. This is valuation context, not investment advice.
      </footer>
    </div>
  );
}

function StatisticRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <tr>
      <th scope="row">{label}</th>
      <td className={strong ? "historical-stat-strong" : undefined}>{value}</td>
    </tr>
  );
}

function PointInspection({
  data,
  observation,
  status,
  metricId,
  selectedDate,
  onDateChange,
}: {
  data: HistoricalValuationViewModel;
  observation: HistoricalValuationObservation | null;
  status: "ready" | "loading" | "error";
  metricId: HistoricalValuationMetricId;
  selectedDate: string;
  onDateChange: (date: string) => void;
}) {
  const definition = HISTORICAL_METRIC_DEFINITION_BY_ID.get(metricId)!;
  const metric = COMPS_METRIC_BY_ID.get(metricId)!;
  const denominator = observation?.components.denominators[definition.denominator] ?? null;
  const state = observation?.multiples[metricId] ?? { status: "missing", reason: "Point detail is unavailable." };
  const denominatorAttrs = observation?.financialPeriod && denominator !== null
    ? cellAttrs(
        definition.sourceKey,
        definition.sourceKind,
        observation.financialPeriod.key,
        data.ticker,
      )
    : {};
  const sharesAttrs = observation?.shareBasis.periodKey && observation.shareBasis.value !== null
    ? cellAttrs(
        observation.shareBasis.kind === "splitAdjustedPeriodEnd" ? "sharesOutstanding" : "sharesDiluted",
        "item",
        observation.shareBasis.periodKey,
        data.ticker,
      )
    : {};
  const resultAttrs = observation
    ? cellAttrs(metricId, "historical", observation.marketDate, data.ticker)
    : {};

  return (
    <section aria-labelledby="historical-point-heading" className="historical-point-section">
      <div className="historical-section-heading">
        <div>
          <h2 id="historical-point-heading">Point Inspection</h2>
          <p>Market and accounting dates are intentionally separate. Source-enabled SEC values are underlined.</p>
        </div>
        <label>
          <span>Historical Point</span>
          <select value={selectedDate} onChange={(event) => onDateChange(event.target.value)}>
            {[...data.series].reverse().map((point) => (
              <option key={point.marketDate} value={point.marketDate}>{formatDate(point.marketDate)}</option>
            ))}
          </select>
        </label>
      </div>

      {!observation && (
        <p role="status" aria-live="polite" className="historical-state-note">
          {status === "loading" ? "Loading point-in-time components…" : "Point details could not be loaded."}
        </p>
      )}

      {observation && <div className="historical-point-grid">
        <dl>
          <PointTerm label="Market Date" value={formatDate(observation.marketDate)} />
          <PointTerm label="Financial Period" value={observation.financialPeriod?.label ?? "Unavailable"} />
          <PointTerm label="Financial Period End" value={formatDate(observation.financialPeriod?.end)} />
          <PointTerm label="Financial Filing Date" value={formatDate(observation.financialPeriod?.filingDate)} />
          <PointTerm label="Balance Sheet Date" value={formatDate(observation.balanceSheet?.end)} />
          <PointTerm label="Balance Filing Date" value={formatDate(observation.balanceSheet?.filingDate)} />
          <PointTerm label="Debt Date" value={formatDate(observation.balanceSheet?.debtEnd)} />
          <PointTerm label="Debt Filing Date" value={formatDate(observation.balanceSheet?.debtFilingDate)} />
        </dl>

        <div className="historical-point-table-wrap">
          <table>
            <caption>{metric.label} components on {formatDate(observation.marketDate)}</caption>
            <thead><tr><th scope="col">Component</th><th scope="col">Value</th><th scope="col">Basis</th></tr></thead>
            <tbody>
              <tr><th scope="row">Market Price</th><td>{formatPrice(observation.marketPrice)}</td><td>{observation.marketPriceSource}</td></tr>
              <tr>
                <th scope="row">Reported Share Count</th>
                <td className={Object.keys(sharesAttrs).length ? "pv-cell" : undefined} {...sharesAttrs}>{formatCompact(observation.shareBasis.reportedValue, 1)}</td>
                <td>SEC-reported source value</td>
              </tr>
              <tr>
                <th scope="row">Analytical Share Count</th>
                <td>{formatCompact(observation.shareBasis.value, 1)}</td>
                <td>{shareBasisLabel(observation)}</td>
              </tr>
              <tr><th scope="row">Market Capitalization</th><td>{formatCurrency(observation.components.marketCap, 1)}</td><td>Price × share count</td></tr>
              <tr>
                <th scope="row">Net Debt / (Net Cash)</th>
                <td>{formatCurrency(observation.components.netDebt, 1)}</td>
                <td>{observation.balanceSheet ? `${formatDate(observation.balanceSheet.end)} snapshot` : "Unavailable"}</td>
              </tr>
              <tr><th scope="row">Enterprise Value</th><td>{formatCurrency(observation.components.enterpriseValue, 1)}</td><td>Market cap + net debt + NCI</td></tr>
              <tr>
                <th scope="row">{COMPS_METRIC_BY_ID.get(definition.denominator)?.label ?? denominatorLabel(definition.denominator)}</th>
                <td className={Object.keys(denominatorAttrs).length ? "pv-cell" : undefined} {...denominatorAttrs}>{formatDenominator(definition.denominator, denominator)}</td>
                <td>{observation.financialPeriod?.label ?? "Unavailable"} · available {formatDate(observation.components.denominatorAvailableOn[definition.denominator] ?? undefined)}</td>
              </tr>
              <tr className="historical-result-row"><th scope="row">{metric.shortLabel}</th><td className="pv-cell" {...resultAttrs}>{formatState(state, metricId)}</td><td>{definition.formula}</td></tr>
            </tbody>
          </table>
          {state.status !== "valid" && <p role="status" className="historical-state-note">{state.reason}</p>}
        </div>
      </div>}
    </section>
  );
}

function denominatorLabel(id: string): string {
  return ({
    revenue: "Revenue",
    ebitda: "EBITDA",
    ebit: "EBIT / Operating Income",
    dilutedEps: "Diluted EPS",
    freeCashFlow: "Free Cash Flow",
  } as Record<string, string>)[id] ?? id;
}

function formatDenominator(id: string, value: number | null): string {
  return id === "dilutedEps" ? formatPrice(value) : formatCurrency(value, 1);
}

function shareBasisLabel(observation: HistoricalValuationObservation): string {
  if (observation.shareBasis.kind === "unavailable") return "Unavailable";
  const basis = observation.shareBasis.kind === "splitAdjustedPeriodEnd"
    ? "Period-end shares"
    : "Diluted weighted-average fallback";
  const factor = observation.shareBasis.adjustmentFactor !== 1
    ? ` · ${observation.shareBasis.adjustmentFactor.toFixed(2)}× split factor`
    : "";
  return `${basis} · ${formatDate(observation.shareBasis.periodEnd ?? undefined)}${factor}`;
}

function PointTerm({ label, value }: { label: string; value: string }) {
  return <div><dt>{label}</dt><dd>{value}</dd></div>;
}
