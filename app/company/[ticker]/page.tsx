import { StaticChart } from "@/components/charts/StaticChart";
import { loadCompanyOrNotFound } from "@/lib/company-data";
import { formatCurrency, formatDate, formatMetric, formatPercent } from "@/lib/format";
import { METRIC_BY_KEY, computeMetricSeries, cagr, shareBasisOf } from "@/lib/metrics";
import type { LineItemKey } from "@/lib/types";

/**
 * Serve this route from the host's cache for an hour before regenerating.
 *
 * Without it every visitor triggers a fresh SEC fetch. SEC's fair-access policy
 * is per-address, and a public deployment shares one egress across many
 * instances, so uncached traffic could collectively breach the limit and get
 * the deployment blocked. Filings change daily at most, so an hour costs
 * nothing in accuracy.
 */
export const revalidate = 3600;


export default async function OverviewPage({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = await params;
  const { financials, prices, marketCap, enterpriseValue, balanceSheet } =
    await loadCompanyOrNotFound(ticker);

  const basis = shareBasisOf(financials, prices?.splits ?? null);
  const annualKeys = financials.annual.map((p) => p.key);
  const recent = annualKeys.slice(-10);
  const latest = annualKeys.at(-1) ?? "";
  const fact = (key: LineItemKey) => financials.facts[key]?.[latest]?.value ?? null;

  function metricValue(key: string) {
    const metric = METRIC_BY_KEY.get(key);
    if (!metric) return null;
    return computeMetricSeries(metric, financials.facts, annualKeys, basis).at(-1) ?? null;
  }

  const revenueSeries = recent.map((k) => financials.facts.revenue?.[k]?.value ?? null);
  const incomeSeries = recent.map((k) => financials.facts.netIncome?.[k]?.value ?? null);
  const fcfSeries = recent.map((k) => {
    const ocf = financials.facts.operatingCashFlow?.[k]?.value ?? null;
    if (ocf === null) return null;
    return ocf - (financials.facts.capex?.[k]?.value ?? 0);
  });

  const marginMetrics = ["grossMargin", "operatingMargin", "netMargin"] as const;
  const marginSeries = marginMetrics.map((key) => {
    const metric = METRIC_BY_KEY.get(key)!;
    return {
      name: metric.label,
      values: computeMetricSeries(metric, financials.facts, recent, basis),
      unit: "percent" as const,
    };
  });

  // The span comes back from the calculation rather than being assumed from the
  // window length, so the label matches the years actually measured.
  const revenueCagr = cagr(revenueSeries);

  // EBIT plus depreciation and amortization, both as reported. Null unless both
  // are present, so a partial figure is never shown as EBITDA.
  const ebit = fact("operatingIncome");
  const da = fact("depreciationAmortization");
  const ebitda = ebit !== null && da !== null ? ebit + da : null;

  // Two tiers: scale and profitability lead, capital structure and returns
  // follow. Giving every figure the same weight made the page a wall of
  // equally-loud numbers with no reading order.
  const primary = [
    { label: "Revenue", value: formatCurrency(fact("revenue")) },
    { label: "EBITDA", value: formatCurrency(ebitda) },
    { label: "Net Income", value: formatCurrency(fact("netIncome")) },
    { label: "Free Cash Flow", value: formatCurrency(fcfSeries.at(-1) ?? null) },
  ];

  const secondary = [
    { label: "Operating Margin", value: formatMetric(metricValue("operatingMargin"), "percent") },
    { label: "ROIC", value: formatMetric(metricValue("roic"), "percent") },
    { label: "Return on Equity", value: formatMetric(metricValue("roe"), "percent") },
    {
      label: revenueCagr.value === null ? "Revenue CAGR" : `Revenue CAGR ${revenueCagr.years}y`,
      value: revenueCagr.value === null ? "—" : formatPercent(revenueCagr.value),
    },
    { label: "Enterprise Value", value: formatCurrency(enterpriseValue) },
    {
      // The same canonical figure the DCF bridges with, rather than a second
      // per-year calculation that disagreed for debt-free filers.
      label: balanceSheet && (balanceSheet.netDebt ?? 0) < 0 ? "Net Cash" : "Net Debt",
      value: formatCurrency(
        balanceSheet?.netDebt === null || balanceSheet?.netDebt === undefined
          ? null
          : Math.abs(balanceSheet.netDebt),
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <section>
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded border border-border bg-border sm:grid-cols-4">
          {primary.map((item) => (
            <div key={item.label} className="bg-raised px-3.5 py-2.5">
              <div className="text-[10px] font-medium uppercase tracking-wider text-ink-faint">
                {item.label}
              </div>
              <div className="tabular mt-1 text-[19px] font-semibold leading-none">{item.value}</div>
            </div>
          ))}
        </div>

        <dl className="mt-2 grid grid-cols-2 gap-px overflow-hidden rounded border border-border bg-border sm:grid-cols-3 lg:grid-cols-6">
          {secondary.map((item) => (
            <div key={item.label} className="bg-raised px-3.5 py-2">
              <dt className="text-[10px] font-medium uppercase tracking-wider text-ink-faint">
                {item.label}
              </dt>
              <dd className="tabular mt-0.5 text-[14px] font-semibold leading-none">{item.value}</dd>
            </div>
          ))}
        </dl>

        <p className="mt-2 text-[11px] text-ink-faint">
          FY ended {formatDate(financials.annual.at(-1)?.end)} · market cap{" "}
          {formatCurrency(marketCap)}
          {prices ? ` · ${prices.source}` : " · price data unavailable"}
        </p>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <Panel title="Revenue & Net Income" note={`Last ${recent.length} fiscal years`}>
          <StaticChart
            categories={recent.map((k) => `FY${k}`)}
            series={[
              { name: "Revenue", values: revenueSeries, unit: "currency" },
              { name: "Net Income", values: incomeSeries, unit: "currency" },
            ]}
            kind="bar"
            height={280}
          />
        </Panel>

        <Panel title="Margins" note="Gross, operating, and net">
          <StaticChart
            categories={recent.map((k) => `FY${k}`)}
            series={marginSeries}
            kind="line"
            height={280}
          />
        </Panel>

        <Panel title="Free Cash Flow" note="Operating cash flow less capital expenditures">
          <StaticChart
            categories={recent.map((k) => `FY${k}`)}
            series={[{ name: "Free Cash Flow", values: fcfSeries, unit: "currency" }]}
            kind="bar"
            height={260}
          />
        </Panel>

        <Panel title="Price" note={prices ? "10-year split-adjusted close" : "Unavailable"}>
          {prices?.points.length ? (
            <StaticChart
              // One point per month keeps a decade of daily closes readable.
              categories={monthly(prices.points).map((p) => p.date.slice(0, 7))}
              series={[
                {
                  name: "Close",
                  values: monthly(prices.points).map((p) => p.close),
                  unit: "perShare",
                },
              ]}
              kind="line"
              height={260}
            />
          ) : (
            <p className="px-1 py-8 text-center text-[13px] text-ink-muted">
              Price history is unavailable for this ticker.
            </p>
          )}
        </Panel>
      </section>
    </div>
  );
}

/** Thin daily closes to one per month so a ten-year line stays legible. */
function monthly<T extends { date: string }>(points: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const point of points) {
    const month = point.date.slice(0, 7);
    if (seen.has(month)) continue;
    seen.add(month);
    out.push(point);
  }
  return out;
}

function Panel({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded border border-border bg-raised p-3">
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">{title}</h2>
        {note && <span className="text-[11px] text-ink-faint">{note}</span>}
      </div>
      {children}
    </div>
  );
}
