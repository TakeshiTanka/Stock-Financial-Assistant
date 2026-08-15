import { CompanyTabs } from "@/components/CompanyTabs";
import { WatchlistButton } from "@/components/WatchlistButton";
import { loadCompanyOrNotFound } from "@/lib/company-data";
import { formatCurrency, formatDate, formatPercent, formatPrice } from "@/lib/format";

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


export async function generateMetadata({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = await params;
  // Just the ticker — the root layout's template appends the app name, and
  // repeating it here produced "AAPL — Equity Research · Equity Research".
  return { title: ticker.toUpperCase() };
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
  const { profile } = financials;
  const change = prices?.change1y ?? null;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4">
        <div>
          <div className="flex items-baseline gap-3">
            <h1 className="font-mono text-[26px] font-semibold tracking-tight">{profile.ticker}</h1>
            <span className="text-[15px] text-ink-muted">{profile.name}</span>
          </div>
          <p className="mt-1 text-[12px] text-ink-faint">
            {profile.sicDescription ?? "—"}
            {profile.exchange ? ` · ${profile.exchange}` : ""} · CIK {profile.cik}
            {financials.annual.at(-1) ? ` · FY end ${formatDate(financials.annual.at(-1)!.end)}` : ""}
          </p>
          <div className="mt-2">
            <WatchlistButton ticker={profile.ticker} name={profile.name} />
          </div>
        </div>

        <div className="flex items-end gap-6">
          <Stat label="Price" value={formatPrice(prices?.latest)} />
          <Stat
            label="1Y Change"
            value={change === null ? "—" : formatPercent(change)}
            tone={change === null ? undefined : change >= 0 ? "positive" : "negative"}
          />
          <Stat label="Market Cap" value={formatCurrency(marketCap)} />
        </div>
      </div>

      <CompanyTabs ticker={symbol} />
      <div className="pt-6">{children}</div>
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
  const color =
    tone === "positive" ? "text-positive" : tone === "negative" ? "text-negative" : "text-ink";
  return (
    <div className="text-right">
      <div className="text-[11px] uppercase tracking-wide text-ink-faint">{label}</div>
      <div className={`tabular text-[17px] font-semibold ${color}`}>{value}</div>
    </div>
  );
}
