import { TearSheetBuilder } from "@/components/tear-sheet/TearSheetBuilder";
import { loadCompanyOrNotFound } from "@/lib/company-data";
import { buildCompanyOverview } from "@/lib/overview";
import { companySectionMetadata } from "@/lib/metadata";
import { buildTearSheetData } from "@/lib/tear-sheet";

export const revalidate = 3600;

export function generateMetadata({ params }: { params: Promise<{ ticker: string }> }) {
  return companySectionMetadata(params, "Tear Sheet Builder");
}

export default async function TearSheetBuilderPage({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = await params;
  const data = await loadCompanyOrNotFound(ticker);
  const overview = buildCompanyOverview(data);
  return <TearSheetBuilder data={buildTearSheetData(overview)} />;
}
