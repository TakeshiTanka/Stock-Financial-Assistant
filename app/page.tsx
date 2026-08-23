import Link from "next/link";
import { SearchBox } from "@/components/SearchBox";

const EXAMPLES = [
  { ticker: "AAPL", name: "Apple", description: "Large-cap technology" },
  { ticker: "MSFT", name: "Microsoft", description: "Cloud and enterprise software" },
  { ticker: "AMZN", name: "Amazon", description: "Commerce and cloud infrastructure" },
  { ticker: "ANET", name: "Arista Networks", description: "Networking and AI infrastructure" },
];

const CAPABILITIES = [
  ["Financial Statements", "Annual and quarterly SEC/XBRL statements with filing traceability."],
  ["Ratios", "Profitability, returns, growth, leverage, cash flow, and per-share analysis."],
  ["DCF Valuation", "Five-year unlevered valuation with Bear, Base, and Bull scenarios."],
  ["Capital Allocation", "CapEx, buybacks, dividends, acquisitions, and share-count behavior."],
  ["Chart Studio", "Presentation-ready charts with PNG, SVG, and CSV export."],
  ["Tear Sheets", "Static and configurable one-page equity research summaries."],
  ["Presentation Builder", "Eight constrained research slide templates with PDF export."],
];

export default function HomePage() {
  return (
    <div className="mx-auto max-w-5xl pb-12 pt-7">
      <section className="border-b border-border pb-10 pt-4" aria-labelledby="platform-title">
        <h1 id="platform-title" className="text-[34px] font-semibold leading-tight">
          Financial Analysis Platform
        </h1>
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-ink-muted">
          Institutional-style public-company research built from SEC filings and supplementary
          market data. Every analytical value preserves missing-data semantics and filing provenance.
        </p>
        <div className="mt-7 max-w-2xl">
          <SearchBox autoFocus large />
        </div>
      </section>

      <section className="py-9" aria-labelledby="example-companies">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 id="example-companies" className="text-[15px] font-semibold">
              Example Companies
            </h2>
            <p className="mt-1 text-[12.5px] text-ink-muted">
              Start with a complete research workflow. Financial values load from canonical data.
            </p>
          </div>
        </div>
        <div className="mt-4 grid border-t border-border sm:grid-cols-2">
          {EXAMPLES.map((example) => (
            <Link
              key={example.ticker}
              href={`/company/${example.ticker}`}
              className="group flex min-w-0 items-center justify-between gap-5 border-b border-border px-1 py-4 sm:odd:pr-6 sm:even:border-l sm:even:pl-6"
            >
              <span className="min-w-0">
                <span className="block text-[13.5px] font-semibold">{example.name}</span>
                <span className="mt-0.5 block text-[11.5px] text-ink-faint">
                  {example.ticker} · {example.description}
                </span>
              </span>
              <span className="shrink-0 text-[11.5px] font-medium text-accent group-hover:underline">
                View research
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section className="border-t border-border py-9" aria-labelledby="research-capabilities">
        <h2 id="research-capabilities" className="text-[15px] font-semibold">
          Research Capabilities
        </h2>
        <div className="mt-4 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
          {CAPABILITIES.map(([title, description]) => (
            <div key={title} className="border-t border-border py-3.5">
              <h3 className="text-[12.5px] font-semibold">{title}</h3>
              <p className="mt-1 text-[12px] leading-relaxed text-ink-muted">{description}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="border-t border-border pt-9" aria-labelledby="methodology">
        <h2 id="methodology" className="text-[15px] font-semibold">
          Methodology
        </h2>
        <dl className="mt-4 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-4">
          <Method label="Source" value="SEC EDGAR / XBRL" />
          <Method label="Resolution" value="Canonical metrics" />
          <Method label="Traceability" value="Filing-level provenance" />
          <Method label="Data rule" value="Missing is not zero" />
        </dl>
      </section>
    </div>
  );
}

function Method({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-t border-border py-3">
      <dt className="text-[10px] font-semibold uppercase text-ink-faint">{label}</dt>
      <dd className="mt-1 text-[12.5px] font-medium">{value}</dd>
    </div>
  );
}
