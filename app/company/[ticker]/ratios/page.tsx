import { loadCompanyOrNotFound } from "@/lib/company-data";
import { formatMetric } from "@/lib/format";
import { computeMetricSeries, metricGroups } from "@/lib/metrics";

export default async function RatiosPage({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = await params;
  const { financials } = await loadCompanyOrNotFound(ticker);

  const periods = financials.annual.slice(-10);
  const periodKeys = periods.map((p) => p.key);
  const groups = metricGroups();

  return (
    <div className="space-y-7">
      <p className="text-[12px] text-ink-faint">
        Every ratio is computed from the as-reported line items on the Financials tab — nothing here
        is sourced from a third party. Hover a row for its definition.
      </p>

      {groups.map(({ group, metrics }) => {
        const rows = metrics
          .map((metric) => ({
            metric,
            values: computeMetricSeries(metric, financials.facts, periodKeys),
          }))
          .filter((row) => row.values.some((v) => v !== null));

        if (!rows.length) return null;

        return (
          <section key={group}>
            <h2 className="mb-2 text-[14px] font-semibold">{group}</h2>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-border bg-surface">
                    <th className="sticky-col min-w-[220px] px-3 py-2 text-left font-medium">
                      Metric
                    </th>
                    {periods.map((p) => (
                      <th key={p.key} className="tabular min-w-[92px] px-3 py-2 text-right font-medium">
                        FY{p.fiscalYear}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ metric, values }) => (
                    <tr key={metric.key} className="border-b border-border last:border-0">
                      <td className="sticky-col px-3 py-1.5" title={metric.description}>
                        {metric.label}
                      </td>
                      {values.map((value, i) => (
                        <td key={i} className="tabular px-3 py-1.5 text-right">
                          {formatMetric(value, metric.format)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}
