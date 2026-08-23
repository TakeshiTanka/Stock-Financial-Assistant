import Link from "next/link";
import { ProvenanceScope } from "@/components/provenance/ProvenanceTable";
import { QuarterlyFinancials } from "@/components/QuarterlyFinancials";
import { StatementTable } from "@/components/StatementTable";
import { loadCompanyOrNotFound } from "@/lib/company-data";
import { companySectionMetadata } from "@/lib/metadata";
import { buildQuarterlyCompanyFinancials } from "@/lib/quarterly";
import type { Statement } from "@/lib/types";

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
  return companySectionMetadata(params, "Financial Statements");
}


const STATEMENTS: Array<{ id: Statement; label: string }> = [
  { id: "income", label: "Income Statement" },
  { id: "balance", label: "Balance Sheet" },
  { id: "cashflow", label: "Cash Flow" },
];

export default async function FinancialsPage({
  params,
  searchParams,
}: {
  params: Promise<{ ticker: string }>;
  searchParams: Promise<{ basis?: string }>;
}) {
  const [{ ticker }, query] = await Promise.all([params, searchParams]);
  const basis = query.basis === "quarterly" ? "quarterly" : "annual";
  const { financials, prices } = await loadCompanyOrNotFound(ticker);
  const symbol = ticker.toUpperCase();
  const limit = basis === "annual" ? 10 : 12;

  return (
    <>
      <ProvenanceScope ticker={financials.profile.ticker} />
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div className="inline-flex rounded border border-border bg-surface p-0.5 text-[12px]">
            {(["annual", "quarterly"] as const).map((option) => (
              <Link
                key={option}
                href={`/company/${symbol}/financials?basis=${option}`}
                className={`rounded px-2.5 py-1 capitalize transition-colors ${
                  basis === option ? "bg-raised font-medium text-ink shadow-sm" : "text-ink-muted"
                }`}
              >
                {option}
              </Link>
            ))}
          </div>
          <p className="text-[11.5px] text-ink-faint">
            As reported to the SEC · select any figure for its XBRL tag and filing · * = computed
          </p>
        </div>

        {basis === "quarterly" ? (
          <QuarterlyFinancials
            model={buildQuarterlyCompanyFinancials(financials, prices?.splits ?? null, { limit })}
          />
        ) : (
          STATEMENTS.map((statement) => (
            <section key={statement.id}>
              <h2 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                {statement.label}
              </h2>
              <StatementTable
                financials={financials}
                statement={statement.id}
                basis={basis}
                limit={limit}
              />
            </section>
          ))
        )}
      </div>
    </>
  );
}
