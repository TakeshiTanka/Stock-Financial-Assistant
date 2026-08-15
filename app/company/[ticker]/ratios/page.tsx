import { ProvenanceCell } from "@/components/provenance/ProvenanceDetail";
import { loadCompanyOrNotFound } from "@/lib/company-data";
import { formatMetric } from "@/lib/format";
import { computeMetricSeries, metricGroups } from "@/lib/metrics";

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
        // Only the values are computed here. Each cell's calculation lineage is
        // fetched when opened, keeping hundreds of unopened audit trails out of
        // the page payload.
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
                          <ProvenanceCell
                            formatted={formatMetric(value, metric.format)}
                            quality={value === null ? "missing" : "reconstructed"}
                            query={{
                              ticker: financials.profile.ticker,
                              period: periods[i].key,
                              metric: metric.key,
                            }}
                          />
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
