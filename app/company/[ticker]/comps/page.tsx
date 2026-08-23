import { CompsWorkbench } from "@/components/comps/CompsWorkbench";
import { buildComparableCompanyFromData } from "@/lib/comps/company";
import { loadCompanyOrNotFound } from "@/lib/company-data";
import { companySectionMetadata } from "@/lib/metadata";

export const revalidate = 3600;

export function generateMetadata({ params }: { params: Promise<{ ticker: string }> }) {
  return companySectionMetadata(params, "Comparable Companies");
}

export default async function CompsPage({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = await params;
  const target = buildComparableCompanyFromData(await loadCompanyOrNotFound(ticker));
  return <CompsWorkbench target={target} />;
}
