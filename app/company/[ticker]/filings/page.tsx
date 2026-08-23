import { loadFilings } from "@/lib/company-data";
import { formatDate } from "@/lib/format";
import { companySectionMetadata } from "@/lib/metadata";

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
  return companySectionMetadata(params, "SEC Filings");
}


export default async function FilingsPage({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = await params;
  const filings = await loadFilings(ticker);

  if (!filings.length) {
    return (
      <p className="rounded-lg border border-border bg-surface px-4 py-8 text-center text-[13px] text-ink-muted">
        No recent filings found for this company.
      </p>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr className="border-b border-border bg-surface">
            <th className="px-3 py-2 text-left font-medium">Form</th>
            <th className="px-3 py-2 text-left font-medium">Period</th>
            <th className="px-3 py-2 text-left font-medium">Filed</th>
            <th className="px-3 py-2 text-left font-medium">Accession</th>
            <th className="px-3 py-2 text-right font-medium">Document</th>
          </tr>
        </thead>
        <tbody>
          {filings.map((filing) => (
            <tr key={filing.accession} className="border-b border-border last:border-0">
              <td className="px-3 py-1.5 font-medium">{filing.form}</td>
              <td className="px-3 py-1.5 text-ink-muted">{formatDate(filing.reportDate)}</td>
              <td className="px-3 py-1.5 text-ink-muted">{formatDate(filing.filingDate)}</td>
              <td className="px-3 py-1.5 font-mono text-[11.5px] text-ink-faint">
                {filing.accession}
              </td>
              <td className="px-3 py-1.5 text-right">
                <a
                  href={filing.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="text-accent hover:underline"
                >
                  Open on EDGAR ↗
                </a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
