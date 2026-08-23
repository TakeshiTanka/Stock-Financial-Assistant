import { PresentationDocument } from "@/components/presentation/PresentationDocument";
import { loadCompanyOrNotFound } from "@/lib/company-data";
import { companySectionMetadata } from "@/lib/metadata";
import {
  buildPresentationDataFromCompany,
  buildPresentationViewModel,
} from "@/lib/presentation";
import { defaultPresentationConfig } from "@/lib/presentation-config";

export const revalidate = 3600;

export function generateMetadata({ params }: { params: Promise<{ ticker: string }> }) {
  return companySectionMetadata(params, "Research Presentation");
}

export default async function PresentationPage({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = await params;
  const data = await loadCompanyOrNotFound(ticker);
  return (
    <PresentationDocument
      model={buildPresentationViewModel(
        buildPresentationDataFromCompany(data),
        defaultPresentationConfig(data.financials.profile.ticker),
      )}
    />
  );
}
