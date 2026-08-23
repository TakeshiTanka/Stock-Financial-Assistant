import { HistoricalValuationWorkbench } from "@/components/historical-valuation/HistoricalValuationWorkbench";
import { loadCompanyOrNotFound } from "@/lib/company-data";
import { buildHistoricalValuationFromData, buildHistoricalValuationViewModel } from "@/lib/historical-valuation/company";
import { companySectionMetadata } from "@/lib/metadata";

export const revalidate = 3600;

export function generateMetadata({ params }: { params: Promise<{ ticker: string }> }) {
  return companySectionMetadata(params, "Historical Valuation");
}

export default async function HistoricalValuationPage({
  params,
}: {
  params: Promise<{ ticker: string }>;
}) {
  const { ticker } = await params;
  const data = buildHistoricalValuationFromData(await loadCompanyOrNotFound(ticker));
  return <HistoricalValuationWorkbench data={buildHistoricalValuationViewModel(data)} />;
}
