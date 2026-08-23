import {
  ProvenanceScope,
  ValueCell,
  rowAttrs,
  tableAttrs,
} from "@/components/provenance/ProvenanceTable";
import { loadCompanyOrNotFound } from "@/lib/company-data";
import { formatMetric } from "@/lib/format";
import { companySectionMetadata } from "@/lib/metadata";
import { computeMetricSeries, metricGroups, shareBasisOf } from "@/lib/metrics";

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

export function generateMetadata({ params }: { params: Promise<{ ticker: string }> }) {
  return companySectionMetadata(params, "Financial Ratios");
}


export default async function RatiosPage({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = await params;
  const { financials, prices } = await loadCompanyOrNotFound(ticker);
  const basis = shareBasisOf(financials, prices?.splits ?? null);

  const periods = financials.annual.slice(-10);
  const periodKeys = periods.map((p) => p.key);
  const groups = metricGroups();

  return (
    <>
      <ProvenanceScope ticker={financials.profile.ticker} />
      <div className="space-y-6">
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
            values: computeMetricSeries(metric, financials.facts, periodKeys, basis),
          }))
          .filter((row) => row.values.some((v) => v !== null));

        if (!rows.length) return null;

        return (
          <section key={group}>
            <h2 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">{group}</h2>
            <div className="overflow-x-auto rounded border border-border">
              <table
                className="w-full border-collapse text-[12.5px]"
                {...tableAttrs("metric", periodKeys)}
              >
                <thead>
                  <tr className="border-b border-border bg-surface">
                    <th className="sticky-col min-w-[200px] px-3 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      Metric
                    </th>
                    {periods.map((p) => (
                      <th key={p.key} className="tabular min-w-[88px] px-3 py-1.5 text-right text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                        FY{p.fiscalYear}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ metric, values }) => (
                    <tr
                      key={metric.key}
                      {...rowAttrs(metric.key)}
                      className="data-row border-t border-border/50"
                    >
                      <td className="sticky-col px-3 py-1" title={metric.description}>
                        {metric.label}
                      </td>
                      {values.map((value, i) => (
                        <ValueCell
                          key={i}
                          formatted={formatMetric(value, metric.format)}
                          quality={value === null ? "missing" : "reconstructed"}
                        />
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
    </>
  );
}
