import { ChartStudio } from "@/components/ChartStudio";
import { loadCompanyOrNotFound } from "@/lib/company-data";
import { companySectionMetadata } from "@/lib/metadata";
import { buildSeriesCatalog } from "@/lib/studio-data";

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
  return companySectionMetadata(params, "Chart Studio");
}


export default async function ChartsPage({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = await params;
  const { financials, prices, marketCap } = await loadCompanyOrNotFound(ticker);
  const catalog = buildSeriesCatalog(financials, prices?.splits ?? null, marketCap);

  return (
    <ChartStudio
      catalog={catalog}
      ticker={financials.profile.ticker}
      companyName={financials.profile.name}
    />
  );
}
