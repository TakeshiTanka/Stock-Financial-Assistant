import { ChartStudio } from "@/components/ChartStudio";
import { loadCompanyOrNotFound } from "@/lib/company-data";
import { buildSeriesCatalog } from "@/lib/studio-data";

export default async function ChartsPage({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = await params;
  const { financials } = await loadCompanyOrNotFound(ticker);
  const catalog = buildSeriesCatalog(financials);

  return (
    <ChartStudio
      catalog={catalog}
      ticker={financials.profile.ticker}
      companyName={financials.profile.name}
    />
  );
}
