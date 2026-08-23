import { PresentationBuilder } from "@/components/presentation/PresentationBuilder";
import { loadCompanyOrNotFound } from "@/lib/company-data";
import { companySectionMetadata } from "@/lib/metadata";
import { buildPresentationDataFromCompany } from "@/lib/presentation";

export const revalidate = 3600;

export function generateMetadata({ params }: { params: Promise<{ ticker: string }> }) {
  return companySectionMetadata(params, "Presentation Builder");
}

export default async function PresentationBuilderPage({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = await params;
  const data = await loadCompanyOrNotFound(ticker);
  return <PresentationBuilder data={buildPresentationDataFromCompany(data)} />;
}
