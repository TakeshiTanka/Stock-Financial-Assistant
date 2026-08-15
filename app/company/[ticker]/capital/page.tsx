import Link from "next/link";
import { ProvenanceScope, ValueCell, rowAttrs, tableAttrs } from "@/components/provenance/ProvenanceTable";
import {
  CAPITAL_USES,
  CAPITAL_USE_DESCRIPTIONS,
  CAPITAL_USE_LABELS,
  SHARE_MEASURES,
  SHARE_MEASURE_DESCRIPTIONS,
  SHARE_MEASURE_LABELS,
  buildBuybackHistory,
  buildCapitalAllocation,
  buildShareCountHistory,
  type CapitalUse,
} from "@/lib/capital-allocation";
import { loadCompanyOrNotFound } from "@/lib/company-data";
import { formatCompact, formatCurrency, formatDate, formatPercent } from "@/lib/format";
import { cagr } from "@/lib/metrics";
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

/**
 * Capital-allocation rows that resolve to a single canonical line item, and so
 * can be traced to one filing figure.
 *
 * The two debt rows are absent because each combines a long-term and a
 * short-term line; they render without a source link rather than pointing at
 * whichever component happens to be larger.
 */
const TRACEABLE: Partial<Record<CapitalUse, LineItemKey>> = {
  capex: "capex",
  buybacks: "buybacks",
  dividends: "dividendsPaid",
  acquisitions: "acquisitions",
};

export default async function CapitalPage({
  params,
  searchParams,
}: {
  params: Promise<{ ticker: string }>;
  searchParams: Promise<{ basis?: string }>;
}) {
  const [{ ticker }, query] = await Promise.all([params, searchParams]);
  const { financials, prices, marketCap } = await loadCompanyOrNotFound(ticker);
  const symbol = financials.profile.ticker;

  const allocation = buildCapitalAllocation(financials, {
    marketCap,
    marketCapAsOf: prices?.asOf ?? null,
    limit: 10,
  });
  const shareCounts = buildShareCountHistory(financials, prices?.splits ?? null, { limit: 10 });
  const buybacks = buildBuybackHistory(allocation, shareCounts);

  // Reported is offered because the filings say what they say; adjusted is the
  // default because a raw series spanning a split is not comparable with itself.
  const reported = query.basis === "reported";
  const shareYears = shareCounts.years;

  const periodKeys = allocation.years.map((y) => y.periodKey);
  const shown = CAPITAL_USES.filter((use) => !allocation.unreported.includes(use));

  // Spend and share count trends, computed from exact values.
  const buybackCagr = cagr(buybacks.map((y) => y.spend));
  const shareCagr = cagr(buybacks.map((y) => y.dilutedShares));

  return (
    <ProvenanceScope ticker={symbol}>
      <div className="space-y-8">
        <p className="text-[12px] text-ink-faint">
          Cash actually paid, read from the financing and investing sections of the cash flow
          statement. A dash means the filer did not report that line — never that it spent nothing.
        </p>

        {/* ------------------------------------------------ capital allocation */}
        <section>
          <h2 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            Capital Allocation
          </h2>
          {shown.length === 0 ? (
            <Empty>This filer reports none of these lines in its cash flow statement.</Empty>
          ) : (
            <div className="overflow-x-auto rounded border border-border">
              <table
                className="w-full border-collapse text-[12.5px]"
                {...tableAttrs("item", periodKeys)}
              >
                <Header periods={allocation.years} />
                <tbody>
                  {shown.map((use) => {
                    const lineItem = TRACEABLE[use];
                    return (
                      <tr
                        key={use}
                        {...(lineItem ? rowAttrs(lineItem) : {})}
                        className="data-row border-t border-border/50"
                      >
                        <td className="sticky-col px-3 py-1" title={CAPITAL_USE_DESCRIPTIONS[use]}>
                          {CAPITAL_USE_LABELS[use]}
                        </td>
                        {allocation.years.map((year, i) =>
                          lineItem ? (
                            <ValueCell
                              key={i}
                              formatted={formatCurrency(year.uses[use])}
                              quality={year.uses[use] === null ? "missing" : "directReported"}
                            />
                          ) : (
                            <td key={i} className="tabular px-3 py-1 text-right">
                              {formatCurrency(year.uses[use])}
                            </td>
                          ),
                        )}
                      </tr>
                    );
                  })}

                  <tr className="border-t border-border-strong font-semibold">
                    <td className="sticky-col px-3 py-1" title="Share repurchases plus dividends paid. Excludes capex, acquisitions and debt repayment — none of which reaches a shareholder.">
                      Capital Returned to Shareholders
                    </td>
                    {allocation.years.map((year, i) => (
                      <td key={i} className="tabular px-3 py-1 text-right">
                        {formatCurrency(year.capitalReturn)}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          )}

          {allocation.unreported.length > 0 && (
            <p className="mt-1.5 text-[11.5px] text-ink-faint">
              Not reported by this filer:{" "}
              {allocation.unreported.map((use) => CAPITAL_USE_LABELS[use]).join(", ")}.
            </p>
          )}
        </section>

        {/* ------------------------------------------------------- ratio block */}
        <section>
          <h2 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            Intensity and Yield
          </h2>
          <div className="overflow-x-auto rounded border border-border">
            <table className="w-full border-collapse text-[12.5px]">
              <Header periods={allocation.years} />
              <tbody>
                <RatioRow
                  label="Capex / Revenue"
                  title="Capital expenditure divided by revenue for the same fiscal year."
                  values={allocation.years.map((y) => y.capexToRevenue)}
                />
                <RatioRow
                  label="Buyback Yield"
                  title="Share repurchases divided by current market capitalisation."
                  values={allocation.years.map((y) => y.buybackYield)}
                />
                <RatioRow
                  label="Capital Return Yield"
                  title="Buybacks plus dividends divided by current market capitalisation."
                  values={allocation.years.map((y) => y.capitalReturnYield)}
                />
              </tbody>
            </table>
          </div>
          <p className="mt-1.5 text-[11.5px] text-ink-faint">
            Yields divide each year&rsquo;s spending by one market capitalisation —{" "}
            {formatCurrency(allocation.marketCap)}
            {allocation.marketCapAsOf ? `, as of ${formatDate(allocation.marketCapAsOf)}` : ""} —
            not by the value of the company in that year. A yield for an older year therefore
            measures past spending against today&rsquo;s size.
          </p>
        </section>

        {/* -------------------------------------------------------- share count */}
        <section>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              Share Count
            </h2>
            {shareCounts.splitAdjusted && (
              <div className="inline-flex rounded border border-border bg-surface p-0.5 text-[12px]">
                {[
                  { key: "adjusted", label: "Split Adjusted" },
                  { key: "reported", label: "As Reported" },
                ].map((option) => {
                  const active = (option.key === "reported") === reported;
                  return (
                    <Link
                      key={option.key}
                      href={`/company/${symbol}/capital?basis=${option.key}`}
                      className={`rounded px-2.5 py-1 transition-colors ${
                        active ? "bg-raised font-medium text-ink shadow-sm" : "text-ink-muted"
                      }`}
                    >
                      {option.label}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          <div className="overflow-x-auto rounded border border-border">
            <table
              className="w-full border-collapse text-[12.5px]"
              {...tableAttrs("item", shareYears.map((y) => y.periodKey))}
            >
              <Header periods={shareYears} />
              <tbody>
                {SHARE_MEASURES.map((measure) => (
                  <tr
                    key={measure}
                    {...rowAttrs(measure)}
                    className="data-row border-t border-border/50"
                  >
                    <td className="sticky-col px-3 py-1" title={SHARE_MEASURE_DESCRIPTIONS[measure]}>
                      {SHARE_MEASURE_LABELS[measure]}
                    </td>
                    {shareYears.map((year, i) => (
                      <ValueCell
                        key={i}
                        formatted={formatCompact(
                          reported ? year.reported[measure] : year.adjusted[measure],
                        )}
                        quality={
                          (reported ? year.reported[measure] : year.adjusted[measure]) === null
                            ? "missing"
                            : reported || year.splitFactor === 1
                              ? "directReported"
                              : "restated"
                        }
                      />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-1.5 text-[11.5px] text-ink-faint">
            {!shareCounts.splitsKnown
              ? "Split history could not be retrieved, so these are the counts exactly as filed."
              : !shareCounts.splitAdjusted
                ? "This company has never split, so reported and adjusted counts are the same."
                : reported
                  ? "As filed. Counts either side of a split sit on different bases and are not comparable with each other."
                  : "Restated onto the current share basis, so the series is comparable across splits. Weighted averages and the period-end count are different measures and are not interchangeable."}
          </p>

          {/* Changes are struck on the adjusted diluted series and on exact values. */}
          <div className="mt-3 flex flex-wrap gap-6">
            {shareCounts.changes.map((change) => (
              <div key={change.years}>
                <div className="text-[11px] uppercase tracking-wider text-ink-faint">
                  {change.years}Y Change
                </div>
                <div
                  className={`tabular text-[15px] font-semibold ${
                    change.change === null
                      ? "text-ink-muted"
                      : change.change < 0
                        ? "text-positive"
                        : "text-ink"
                  }`}
                >
                  {change.change === null ? "—" : formatPercent(change.change)}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* --------------------------------------------------- buyback evidence */}
        {!allocation.unreported.includes("buybacks") && (
          <section>
            <h2 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              Repurchases and the Share Count
            </h2>
            <div className="overflow-x-auto rounded border border-border">
              <table className="w-full border-collapse text-[12.5px]">
                <Header periods={buybacks.map((y) => ({ fiscalYear: y.fiscalYear }))} />
                <tbody>
                  <RatioRow
                    label="Repurchase Spend"
                    title="Cash paid to repurchase common stock."
                    values={buybacks.map((y) => y.spend)}
                    format={formatCurrency}
                  />
                  <RatioRow
                    label="Diluted Shares"
                    title="Weighted-average diluted shares, restated onto the current basis."
                    values={buybacks.map((y) => y.dilutedShares)}
                    format={formatCompact}
                  />
                </tbody>
              </table>
            </div>
            <p className="mt-1.5 text-[11.5px] text-ink-faint">
              Repurchase spend{" "}
              {buybackCagr.value === null
                ? "has no measurable trend"
                : `compounded ${formatPercent(buybackCagr.value)} a year over ${buybackCagr.years}y`}
              ; the diluted count{" "}
              {shareCagr.value === null
                ? "has no measurable trend"
                : `moved ${formatPercent(shareCagr.value)} a year over ${shareCagr.years}y`}
              . Shown together as evidence — whether repurchases outpaced issuance is a judgement
              about the business, not a property of these two series.
            </p>
          </section>
        )}
      </div>
    </ProvenanceScope>
  );
}

function Header({ periods }: { periods: Array<{ fiscalYear: number }> }) {
  return (
    <thead>
      <tr className="border-b border-border bg-surface">
        <th className="sticky-col min-w-[220px] px-3 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
          Item
        </th>
        {periods.map((period) => (
          <th
            key={period.fiscalYear}
            className="tabular min-w-[88px] px-3 py-1.5 text-right text-[11px] font-semibold uppercase tracking-wider text-ink-muted"
          >
            FY{period.fiscalYear}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function RatioRow({
  label,
  title,
  values,
  format = formatPercent,
}: {
  label: string;
  title: string;
  values: Array<number | null>;
  format?: (value: number | null) => string;
}) {
  return (
    <tr className="data-row border-t border-border/50">
      <td className="sticky-col px-3 py-1" title={title}>
        {label}
      </td>
      {values.map((value, i) => (
        <td key={i} className="tabular px-3 py-1 text-right">
          {format(value)}
        </td>
      ))}
    </tr>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-lg border border-border bg-surface px-4 py-6 text-center text-[13px] text-ink-muted">
      {children}
    </p>
  );
}
