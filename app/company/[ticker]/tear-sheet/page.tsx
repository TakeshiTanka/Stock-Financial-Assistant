import { TearSheetDocument } from "@/components/tear-sheet/TearSheetDocument";
import { loadCompanyOrNotFound } from "@/lib/company-data";
import { buildCompanyOverview } from "@/lib/overview";
import { companySectionMetadata } from "@/lib/metadata";
import { buildTearSheetViewModel } from "@/lib/tear-sheet";

export const revalidate = 3600;

export function generateMetadata({ params }: { params: Promise<{ ticker: string }> }) {
  return companySectionMetadata(params, "Research Tear Sheet");
}

export default async function TearSheetPage({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = await params;
  const data = await loadCompanyOrNotFound(ticker);
  const overview = buildCompanyOverview(data);
  const model = buildTearSheetViewModel(overview);

  return <TearSheetDocument model={model} />;
}
