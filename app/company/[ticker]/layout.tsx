import { CompanyTabs } from "@/components/CompanyTabs";
import { WatchlistButton } from "@/components/WatchlistButton";
import { loadCompanyOrNotFound } from "@/lib/company-data";
import { formatCurrency, formatDate, formatPercent, formatPrice } from "@/lib/format";
import { companySectionMetadata } from "@/lib/metadata";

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
export const runtime = "nodejs";
export const maxDuration = 30;


export async function generateMetadata({ params }: { params: Promise<{ ticker: string }> }) {
  return companySectionMetadata(params, "Financial Analysis");
}

export default async function CompanyLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ ticker: string }>;
}) {
  const { ticker } = await params;
  const symbol = ticker.toUpperCase();

  const { financials, prices, marketCap } = await loadCompanyOrNotFound(symbol);
  const latest = financials.annual.at(-1);
  const { profile } = financials;
  const change = prices?.change1y ?? null;

  return (
    <div>
      {/* Ticker and market figures share one baseline so the eye reads identity
          and price together; metadata sits beneath in a single muted line
          rather than claiming its own rows. */}
      <header className="company-chrome flex flex-wrap items-start justify-between gap-x-8 gap-y-3 border-b border-border pb-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="text-[24px] font-semibold leading-none tracking-tight">
              {profile.ticker}
            </h1>
            <span className="truncate text-[14px] text-ink-secondary">{profile.name}</span>
            <WatchlistButton ticker={profile.ticker} name={profile.name} />
          </div>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-faint">
            {[
              profile.exchange,
              profile.sicDescription,
              latest ? `FY end ${formatDate(latest.end)}` : null,
              `CIK ${profile.cik}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>

        <dl className="flex shrink-0 items-start gap-7">
          <Stat label="Price" value={formatPrice(prices?.latest)} />
          <Stat
            label="1Y"
            value={change === null ? "—" : formatPercent(change)}
            tone={change === null ? undefined : change >= 0 ? "positive" : "negative"}
          />
          <Stat label="Market Cap" value={formatCurrency(marketCap)} />
        </dl>
      </header>

      {financials.stale && (
        <p
          role="status"
          className="mt-3 border-l-2 border-warning bg-surface px-3 py-2 text-[11.5px] text-ink-muted"
        >
          SEC EDGAR is temporarily unavailable. Financial statements reflect the bounded cached
          dataset assembled {formatDate(financials.fetchedAt)}.
        </p>
      )}

      <CompanyTabs ticker={symbol} />
      <div className="company-content pt-5">{children}</div>
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "positive" | "negative";
}) {
  return (
    <div className="text-right">
      <dd
        className={`tabular text-[17px] font-semibold leading-none ${
          tone === "positive" ? "text-positive" : tone === "negative" ? "text-negative" : "text-ink"
        }`}
      >
        {value}
      </dd>
      <dt className="mt-1 text-[10px] font-medium uppercase tracking-wider text-ink-faint">
        {label}
      </dt>
    </div>
  );
}
