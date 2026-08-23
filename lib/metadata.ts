import type { Metadata } from "next";

export async function companySectionMetadata(
  params: Promise<{ ticker: string }>,
  section: string,
): Promise<Metadata> {
  const { ticker } = await params;
  const symbol = ticker.toUpperCase();
  const title = `${symbol} - ${section}`;
  const description = `${section} for ${symbol}, built from canonical SEC filing data with source provenance.`;
  return {
    title,
    description,
    openGraph: { title, description, type: "website" },
  };
}
