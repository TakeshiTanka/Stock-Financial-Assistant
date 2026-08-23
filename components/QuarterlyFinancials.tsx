import { ValueCell, rowAttrs, tableAttrs } from "@/components/provenance/ProvenanceTable";
import { formatDate, formatLineItem, formatPercent } from "@/lib/format";
import { resolveQuality, type QualityStatus } from "@/lib/provenance";
import type {
  QuarterlyCompanyFinancials,
  QuarterlySeries,
  QuarterlySeriesId,
  QuarterlyValue,
} from "@/lib/quarterly";

function formatted(series: QuarterlySeries, value: number | null): string {
  if (series.format === "percent") return formatPercent(value);
  if (series.format === "perShare") return formatLineItem(value, "USD/shares");
  return formatLineItem(value);
}

function quality(series: QuarterlySeries, point: QuarterlyValue): QualityStatus {
  if (point.status === "missing") return "missing";
  if (series.source.kind === "item") {
    return resolveQuality(series.source.key, point.fact).quality;
  }
  return "reconstructed";
}

function visibleRows(model: QuarterlyCompanyFinancials, ids: QuarterlySeriesId[]) {
  return ids
    .map((id) => model.series[id])
    .filter((series) => series.values.some((point) => point.value !== null));
}

function QuarterlyTable({
  model,
  title,
  ids,
}: {
  model: QuarterlyCompanyFinancials;
  title: string;
  ids: QuarterlySeriesId[];
}) {
  const rows = visibleRows(model, ids);
  if (!rows.length) return null;

  return (
    <section aria-labelledby={`quarterly-${title.toLowerCase().replaceAll(" ", "-")}`}>
      <h2
        id={`quarterly-${title.toLowerCase().replaceAll(" ", "-")}`}
        className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted"
      >
        {title}
      </h2>
      <div className="overflow-x-auto rounded border border-border" tabIndex={0}>
        <table
          className="w-full min-w-max border-collapse text-[12.5px]"
          aria-label={`${title}, quarterly`}
          {...tableAttrs(
            "item",
            model.quarters.map((quarter) => `Q:${quarter.key}`),
          )}
        >
          <thead className="sticky-head">
            <tr className="border-b border-border">
              <th
                scope="col"
                className="sticky-col min-w-[210px] px-3 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wider text-ink-muted"
              >
                Line Item
              </th>
              {model.quarters.map((quarter) => (
                <th
                  key={quarter.key}
                  scope="col"
                  title={`Fiscal ${quarter.fiscalYear} ${quarter.fiscalPeriod}, ended ${formatDate(quarter.end)}`}
                  className="tabular min-w-[92px] px-3 py-1.5 text-right text-[11px] font-semibold text-ink-muted"
                >
                  <span className="block uppercase">{quarter.label}</span>
                  <span className="block text-[9.5px] font-normal text-ink-faint">
                    {quarter.end.slice(5)}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((series) => (
              <tr
                key={series.id}
                {...rowAttrs(series.source.key, series.source.kind)}
                className="data-row border-t border-border/50"
              >
                <th scope="row" className="sticky-col px-3 py-1 text-left font-normal">
                  {series.label}
                </th>
                {series.values.map((point, index) => (
                  <ValueCell
                    key={model.quarters[index].key}
                    formatted={formatted(series, point.value)}
                    quality={quality(series, point)}
                    mark={
                      series.source.kind === "item" && point.status === "derived"
                        ? "D"
                        : undefined
                    }
                  />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function TrendSummary({ model }: { model: QuarterlyCompanyFinancials }) {
  if (!model.latestQuarter) return null;
  return (
    <section aria-labelledby="quarterly-trends" className="border-y border-border py-3">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="quarterly-trends" className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
          Latest Quarter Trend
        </h2>
        <p className="text-[10.5px] text-ink-faint">
          {model.latestQuarter.label} ended {formatDate(model.latestQuarter.end)}
          {model.latestQuarter.durationDays !== null
            ? ` · ${Math.round(model.latestQuarter.durationDays)} days`
            : ""}
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-x-5 gap-y-2 sm:grid-cols-4">
        {model.trends.map((trend) => (
          <div key={trend.id} className="min-w-0 border-l-2 border-border pl-2.5">
            <dt className="truncate text-[10.5px] text-ink-muted">{trend.label}</dt>
            <dd className="tabular mt-0.5 text-[16px] font-semibold">{formatPercent(trend.value)}</dd>
            <div className="tabular text-[10.5px] text-ink-faint">
              {trend.change === null
                ? "Prior quarter unavailable"
                : `${trend.change >= 0 ? "+" : ""}${(trend.change * 10_000).toFixed(0)} bps vs prior quarter`}
            </div>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function QuarterlyFinancials({ model }: { model: QuarterlyCompanyFinancials }) {
  if (!model.quarters.length) {
    return (
      <p className="rounded border border-border bg-surface px-4 py-6 text-center text-[13px] text-ink-muted">
        No reliable standalone quarterly financial data is available for this company.
      </p>
    );
  }

  return (
    <div className="space-y-5">
      <TrendSummary model={model} />
      <QuarterlyTable model={model} title="Income Statement" ids={model.sections.incomeStatement} />
      <QuarterlyTable model={model} title="Balance Sheet" ids={model.sections.balanceSheet} />
      <QuarterlyTable model={model} title="Cash Flow" ids={model.sections.cashFlow} />
      <p className="text-[10.5px] leading-relaxed text-ink-faint">
        D = derived standalone quarter from compatible fiscal YTD facts. * = calculated metric.
        Cash, debt, and net debt use same-date quarter-end balance-sheet facts. EPS is shown as
        reported and, where split history is available, on the current split-adjusted basis.
      </p>
    </div>
  );
}
