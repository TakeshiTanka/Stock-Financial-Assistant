import Link from "next/link";
import { StatementTable } from "@/components/StatementTable";
import { loadCompanyOrNotFound } from "@/lib/company-data";
import type { Statement } from "@/lib/types";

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
  const { financials } = await loadCompanyOrNotFound(ticker);
  const symbol = ticker.toUpperCase();
  const limit = basis === "annual" ? 10 : 12;

  return (
    <div className="space-y-8">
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
          As reported to the SEC · hover any figure for its XBRL tag and filing · * = computed
        </p>
      </div>

      {STATEMENTS.map((statement) => (
        <section key={statement.id}>
          <h2 className="mb-2 text-[14px] font-semibold">{statement.label}</h2>
          <StatementTable
            financials={financials}
            statement={statement.id}
            basis={basis}
            limit={limit}
          />
        </section>
      ))}
    </div>
  );
}
