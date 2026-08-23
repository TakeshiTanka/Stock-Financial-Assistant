import { StaticChart } from "@/components/charts/StaticChart";
import { CAPITAL_USE_LABELS, CAPITAL_USES } from "@/lib/capital-allocation";
import { loadCompanyOrNotFound } from "@/lib/company-data";
import {
  formatCompact,
  formatCurrency,
  formatDate,
  formatFiscalYearEnd,
  formatFormerNames,
  formatHeadquarters,
  formatIncorporation,
  formatMetric,
  formatPercent,
  formatPrice,
} from "@/lib/format";
import { buildCompanyOverview, type ResearchSignal } from "@/lib/overview";

/** Revalidate slowly changing filings while keeping supplementary prices fresh enough for research. */
export const revalidate = 3600;

export default async function OverviewPage({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = await params;
  const data = await loadCompanyOrNotFound(ticker);
  const overview = buildCompanyOverview(data);
  const { profile, market, financial, growth, profitability, capitalStructure, valuation } =
    overview;

  const profileRows = [
    { label: "Company", value: profile.name },
    { label: "Ticker", value: profile.ticker },
    { label: "Exchange", value: profile.exchange ?? null },
    { label: "Industry", value: profile.sicDescription ?? null },
    { label: "SIC", value: profile.sic ?? null },
    { label: "CIK", value: profile.cik },
    { label: "Fiscal Year End", value: formatFiscalYearEnd(profile.fiscalYearEnd) },
    { label: "Incorporated", value: formatIncorporation(profile) },
    { label: "Headquarters", value: formatHeadquarters(profile.businessAddress) },
    { label: "Former Names", value: formatFormerNames(profile) },
  ].filter((row): row is { label: string; value: string } => row.value !== null);

  const marketRows = [
    { label: "Price", value: formatPrice(market.price) },
    { label: "Market Capitalization", value: formatCurrency(market.marketCap) },
    { label: "Enterprise Value", value: formatCurrency(market.enterpriseValue) },
    {
      label: "1Y Performance",
      value: formatPercent(market.change1y),
      tone: market.change1y === null ? undefined : market.change1y >= 0 ? "positive" : "negative",
    },
    {
      label: "52-Week Range",
      value: market.range52Week
        ? `${formatPrice(market.range52Week.low)} - ${formatPrice(market.range52Week.high)}`
        : "—",
    },
  ] as const;

  const financialRows = [
    { label: "Revenue", value: formatCurrency(financial.revenue) },
    { label: financial.operatingEarningsLabel, value: formatCurrency(financial.operatingEarnings) },
    { label: "Net Income", value: formatCurrency(financial.netIncome) },
    { label: "Operating Cash Flow", value: formatCurrency(financial.operatingCashFlow) },
    { label: "Free Cash Flow", value: formatCurrency(financial.freeCashFlow) },
    { label: "Diluted Shares", value: formatCompact(financial.dilutedShares) },
    { label: "Cash & Short-Term Investments", value: formatCurrency(financial.cashAndInvestments) },
    { label: "Total Debt", value: formatCurrency(financial.debt) },
    { label: "Net Debt (Cash)", value: formatCurrency(financial.netDebt) },
  ];

  const capitalYear = overview.capitalAllocation.years.at(-1) ?? null;
  const shareChanges = overview.shareCounts.changes;
  const categories = overview.history.periods.map((period) => `FY${period.fiscalYear}`);
  const allocationChartSeries = CAPITAL_USES.slice(0, 3)
    .map((use) => ({
      name: CAPITAL_CHART_LABELS[use],
      values: overview.capitalAllocation.years.map((year) => year.uses[use]),
      unit: "currency" as const,
    }))
    .filter((series) => series.values.some((value) => value !== null));

  return (
    <div className="space-y-8">
      <div className="flex justify-end">
        <a
          href={`/api/export/${encodeURIComponent(profile.ticker)}`}
          className="inline-flex min-h-9 items-center border border-border bg-raised px-3 text-[12px] font-semibold text-ink-secondary transition-colors hover:border-accent hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          aria-label={`Download ${profile.ticker} financial analysis as an Excel workbook`}
        >
          Download {profile.ticker} Excel (.xlsx)
        </a>
      </div>
      <section aria-labelledby="market-snapshot">
        <SectionHeading
          id="market-snapshot"
          title="Market Snapshot"
          note={market.priceAsOf ? `Price as of ${formatDate(market.priceAsOf)}` : "Price unavailable"}
        />
        <MetricGrid items={marketRows} columns="five" />
        <p className="mt-2 text-[11px] leading-relaxed text-ink-faint">
          {market.priceSource ?? "Supplementary market data unavailable"}.
          {market.enterpriseValueStatus ? ` ${market.enterpriseValueStatus}` : ""}
        </p>
      </section>

      <section className="grid gap-8 border-t border-border pt-5 lg:grid-cols-[minmax(0,5fr)_minmax(320px,4fr)]">
        <div aria-labelledby="company-profile">
          <SectionHeading id="company-profile" title="Company Profile" note="SEC filer metadata" />
          <dl className="grid grid-cols-2 gap-px overflow-hidden border border-border bg-border sm:grid-cols-4">
            {profileRows.map((row, index) => (
              <div
                key={row.label}
                className={`min-h-[68px] bg-raised px-3 py-2.5 ${profileCellSpan(index, profileRows.length)}`}
              >
                <dt className="text-[10px] font-medium uppercase text-ink-faint">{row.label}</dt>
                <dd className="mt-1 break-words text-[13px] font-medium leading-snug text-ink-secondary">
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <div aria-labelledby="research-signals">
          <SectionHeading
            id="research-signals"
            title="Research Signals"
            note="Latest annual observations"
          />
          {overview.signals.length ? (
            <div className="divide-y divide-border border-y border-border">
              {overview.signals.map((signal) => (
                <SignalRow key={signal.id} signal={signal} />
              ))}
            </div>
          ) : (
            <EmptyState>Insufficient adjacent fiscal history for deterministic signals.</EmptyState>
          )}
        </div>
      </section>

      <section className="border-t border-border pt-5" aria-labelledby="financial-snapshot">
        <SectionHeading
          id="financial-snapshot"
          title="Financial Snapshot"
          note={
            overview.latestPeriod
              ? `FY${overview.latestPeriod.fiscalYear} ended ${formatDate(overview.latestPeriod.end)}`
              : "Annual period unavailable"
          }
        />
        <MetricGrid items={financialRows} columns="four" />
        <p className="mt-2 text-[11px] leading-relaxed text-ink-faint">
          Balance sheet as of {formatDate(financial.balanceSheetAsOf ?? undefined)}.
          {financial.debtAsOf && financial.debtAsOf !== financial.balanceSheetAsOf
            ? ` Debt is carried from the filing dated ${formatDate(financial.debtAsOf)}.`
            : ""}{" "}
          {financial.netDebtStatus ?? netDebtNote(financial.netDebt)}
        </p>
      </section>

      <section className="grid gap-7 border-t border-border pt-5 lg:grid-cols-2 xl:grid-cols-4">
        <MetricSection
          id="growth"
          title="Growth"
          rows={[
            ["Revenue YoY", formatPercent(growth.revenueYoy)],
            ["Revenue 3Y CAGR", formatPercent(growth.revenue3yCagr)],
            ["Revenue 5Y CAGR", formatPercent(growth.revenue5yCagr)],
            ["Diluted EPS YoY", formatPercent(growth.epsYoy)],
            ["Free Cash Flow YoY", formatPercent(growth.freeCashFlowYoy)],
            ["Diluted Shares YoY", formatPercent(growth.dilutedSharesYoy)],
          ]}
        />
        <MetricSection
          id="profitability"
          title="Profitability"
          rows={[
            ["Gross Margin", formatPercent(profitability.grossMargin)],
            ...(profitability.ebitdaMargin === null
              ? []
              : [["EBITDA Margin", formatPercent(profitability.ebitdaMargin)]]),
            ["Operating Margin", formatPercent(profitability.operatingMargin)],
            ["Net Margin", formatPercent(profitability.netMargin)],
            ["Free Cash Flow Margin", formatPercent(profitability.freeCashFlowMargin)],
            ["Return on Equity", formatPercent(profitability.returnOnEquity)],
            ["Return on Assets", formatPercent(profitability.returnOnAssets)],
            ["Return on Invested Capital", formatPercent(profitability.returnOnInvestedCapital)],
          ]}
        />
        <div aria-labelledby="capital-structure">
          <SectionHeading id="capital-structure" title="Capital Structure" />
          <ValueRows
            rows={[
              ["Net Debt / (Cash)", formatCurrency(financial.netDebt)],
              ["Net Debt / EBITDA", formatMetric(capitalStructure.netDebtToEbitda, "multiple")],
              ["Debt / Equity", formatMetric(capitalStructure.debtToEquity, "ratio")],
            ]}
          />
          <p className="mt-2 text-[10.5px] leading-relaxed text-ink-faint">
            {capitalStructure.status ?? netDebtNote(financial.netDebt)}
          </p>
        </div>
        <div aria-labelledby="valuation">
          <SectionHeading id="valuation" title="Valuation" />
          <ValueRows
            rows={[
              ["P / E", formatMetric(valuation.priceToEarnings, "multiple")],
              ["EV / Revenue", formatMetric(valuation.enterpriseValueToRevenue, "multiple")],
              ["EV / EBITDA", formatMetric(valuation.enterpriseValueToEbitda, "multiple")],
              ["P / FCF", formatMetric(valuation.priceToFreeCashFlow, "multiple")],
              ["FCF Yield", formatPercent(valuation.freeCashFlowYield)],
              ["DCF Implied Value", formatPrice(valuation.dcf?.impliedSharePrice)],
              ["DCF vs Current", formatPercent(valuation.dcf?.upside)],
            ]}
          />
          <p className="mt-2 text-[10.5px] leading-relaxed text-ink-faint">
            {valuation.dcfStatus}
            {valuation.dcf
              ? ` ${formatPercent(valuation.dcf.wacc)} WACC; ${formatPercent(valuation.dcf.terminalGrowth)} terminal growth.`
              : ""}{" "}
            Multiples are withheld when denominators are missing or non-positive.
          </p>
        </div>
      </section>

      <section className="border-t border-border pt-5" aria-labelledby="capital-allocation">
        <SectionHeading
          id="capital-allocation"
          title="Capital Allocation"
          note={capitalYear ? `FY${capitalYear.fiscalYear}` : "Annual data unavailable"}
        />
        <div className="grid grid-cols-2 gap-px overflow-hidden border border-border bg-border sm:grid-cols-3 xl:grid-cols-6">
          {CAPITAL_USES.map((use) => (
            <div key={use} className="min-h-[70px] bg-raised px-3 py-2.5">
              <div className="text-[10px] font-medium uppercase text-ink-faint">
                {CAPITAL_USE_LABELS[use]}
              </div>
              <div className="tabular mt-1 text-[16px] font-semibold text-ink-secondary">
                {formatCurrency(capitalYear?.uses[use])}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-4 grid gap-5 lg:grid-cols-2 xl:grid-cols-3">
          <div>
            <h3 className="text-[11px] font-semibold uppercase text-ink-muted">
              Latest Ratios
            </h3>
            <ValueRows
              rows={[
                ["CapEx / Revenue", formatPercent(capitalYear?.capexToRevenue)],
                ["Buyback Yield", formatPercent(capitalYear?.buybackYield)],
                ["Capital Return Yield", formatPercent(capitalYear?.capitalReturnYield)],
              ]}
            />
          </div>
          <div>
            <h3 className="text-[11px] font-semibold uppercase text-ink-muted">
              Split-Adjusted Diluted Share Trend
            </h3>
            <dl className="mt-2 grid grid-cols-3 border-y border-border">
              {shareChanges.map((change) => (
                <div key={change.years} className="px-3 py-2.5 text-center">
                  <dt className="text-[10px] text-ink-faint">{change.years}Y Change</dt>
                  <dd className="tabular mt-1 text-[15px] font-semibold">
                    {formatPercent(change.change)}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-[10.5px] leading-relaxed text-ink-faint">
              {overview.shareCounts.splitsKnown
                ? overview.shareCounts.splitAdjusted
                  ? "Historical counts are restated for reported stock splits."
                  : "No stock split affected the displayed history."
                : "Split history was unavailable; share-count comparability is not confirmed."}
            </p>
          </div>
          <div className="text-[10.5px] leading-relaxed text-ink-faint xl:self-end">
            Dashes indicate an unreported line, not zero activity. Capital return equals reported
            share repurchases plus dividends paid; debt issuance and repayment combine disjoint
            maturity buckets without double counting.
          </div>
        </div>
      </section>

      <section className="border-t border-border pt-5" aria-labelledby="historical-trends">
        <SectionHeading
          id="historical-trends"
          title="Historical Trends"
          note={`Last ${overview.history.periods.length} fiscal years`}
        />
        <div className="grid gap-5 lg:grid-cols-2">
          <ChartFigure title="Financial Performance" note="Revenue, earnings, and free cash flow">
            <StaticChart
              categories={categories}
              series={[
                { name: "Revenue", values: overview.history.revenue, unit: "currency" },
                { name: "Net Income", values: overview.history.netIncome, unit: "currency" },
                { name: "Free Cash Flow", values: overview.history.freeCashFlow, unit: "currency" },
              ]}
              kind="bar"
              height={285}
            />
          </ChartFigure>

          <ChartFigure title="Margins" note="Gross, operating, and net">
            <StaticChart
              categories={categories}
              series={[
                { name: "Gross Margin", values: overview.history.grossMargin, unit: "percent" },
                { name: "Operating Margin", values: overview.history.operatingMargin, unit: "percent" },
                { name: "Net Margin", values: overview.history.netMargin, unit: "percent" },
              ]}
              kind="line"
              height={285}
            />
          </ChartFigure>

          <ChartFigure title="Diluted Share Count" note="Current split-adjusted basis">
            <StaticChart
              categories={categories}
              series={[
                { name: "Diluted Shares", values: overview.history.dilutedShares, unit: "shares" },
              ]}
              kind="line"
              height={260}
            />
          </ChartFigure>

          <ChartFigure title="Capital Allocation" note="Reported uses of cash">
            {allocationChartSeries.length ? (
              <StaticChart
                categories={overview.capitalAllocation.years.map((year) => `FY${year.fiscalYear}`)}
                series={allocationChartSeries}
                kind="bar"
                height={260}
              />
            ) : (
              <EmptyState>Capital-allocation lines were not reported for this company.</EmptyState>
            )}
          </ChartFigure>
        </div>
      </section>
    </div>
  );
}

function SectionHeading({ id, title, note }: { id: string; title: string; note?: string }) {
  return (
    <div className="mb-2.5 flex min-h-5 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 id={id} className="text-[11px] font-semibold uppercase text-ink-muted">
        {title}
      </h2>
      {note ? <span className="text-[10.5px] text-ink-faint">{note}</span> : null}
    </div>
  );
}

function MetricGrid({
  items,
  columns,
}: {
  items: ReadonlyArray<{ label: string; value: string; tone?: "positive" | "negative" }>;
  columns: "four" | "five";
}) {
  return (
    <dl
      className={`grid grid-cols-2 gap-px overflow-hidden border border-border bg-border ${
        columns === "five" ? "sm:grid-cols-3 xl:grid-cols-5" : "sm:grid-cols-4"
      }`}
    >
      {items.map((item) => (
        <div key={item.label} className="min-h-[74px] bg-raised px-3.5 py-3">
          <dt className="text-[10px] font-medium uppercase leading-tight text-ink-faint">
            {item.label}
          </dt>
          <dd
            className={`tabular mt-1.5 break-words text-[17px] font-semibold leading-tight ${
              item.tone === "positive"
                ? "text-positive"
                : item.tone === "negative"
                  ? "text-negative"
                  : "text-ink"
            }`}
          >
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function MetricSection({ id, title, rows }: { id: string; title: string; rows: string[][] }) {
  return (
    <div aria-labelledby={id}>
      <SectionHeading id={id} title={title} />
      <ValueRows rows={rows} />
    </div>
  );
}

function ValueRows({ rows }: { rows: string[][] }) {
  return (
    <dl className="divide-y divide-border border-y border-border">
      {rows.map(([label, value]) => (
        <div key={label} className="flex min-h-9 items-center justify-between gap-4 px-1 py-2">
          <dt className="text-[12px] text-ink-muted">{label}</dt>
          <dd className="tabular shrink-0 text-[13px] font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function SignalRow({ signal }: { signal: ResearchSignal }) {
  const border =
    signal.direction === "improving"
      ? "border-positive"
      : signal.direction === "deteriorating"
        ? "border-negative"
        : "border-border-strong";
  return (
    <article className={`border-l-2 ${border} py-2 pl-3 pr-1`}>
      <h3 className="text-[12px] font-semibold leading-tight">{signal.title}</h3>
      <p className="mt-0.5 text-[11px] leading-relaxed text-ink-muted">{signal.detail}</p>
      <p className="mt-0.5 text-[10px] leading-relaxed text-ink-faint">{signal.basis}</p>
    </article>
  );
}

function ChartFigure({
  title,
  note,
  children,
}: {
  title: string;
  note: string;
  children: React.ReactNode;
}) {
  return (
    <figure className="min-w-0 rounded border border-border bg-raised p-3">
      <figcaption className="mb-1 flex min-h-5 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="text-[11px] font-semibold uppercase text-ink-muted">{title}</span>
        <span className="text-[10.5px] text-ink-faint">{note}</span>
      </figcaption>
      {children}
    </figure>
  );
}

function EmptyState({ children }: { children: React.ReactNode }) {
  return (
    <p className="border-y border-border px-2 py-7 text-center text-[12px] text-ink-muted">
      {children}
    </p>
  );
}

function netDebtNote(netDebt: number | null): string {
  if (netDebt === null) return "Net debt is unavailable from the reported balance sheet.";
  if (netDebt < 0) return "Net cash is shown as a negative net-debt value.";
  return "Positive net debt indicates debt exceeds cash and short-term investments.";
}

function profileCellSpan(index: number, count: number): string {
  const isLast = index === count - 1;
  const mobile = count % 2 === 1 && isLast ? "col-span-2" : "";
  const remainder = count % 4;
  const desktop =
    remainder === 1 && isLast
      ? "sm:col-span-4"
      : remainder === 2 && index >= count - 2
        ? "sm:col-span-2"
        : remainder === 3 && isLast
          ? "sm:col-span-2"
          : "";
  return `${mobile} ${desktop}`;
}

const CAPITAL_CHART_LABELS = {
  capex: "CapEx",
  buybacks: "Buybacks",
  dividends: "Dividends",
  acquisitions: "Acquisitions",
  debtIssued: "Debt Issued",
  debtRepaid: "Debt Repaid",
} as const;
