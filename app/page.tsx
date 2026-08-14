import Link from "next/link";
import { SearchBox } from "@/components/SearchBox";

const EXAMPLES = [
  { ticker: "AAPL", name: "Apple" },
  { ticker: "MSFT", name: "Microsoft" },
  { ticker: "NVDA", name: "NVIDIA" },
  { ticker: "GOOGL", name: "Alphabet" },
  { ticker: "COST", name: "Costco" },
  { ticker: "JPM", name: "JPMorgan" },
];

const CAPABILITIES = [
  {
    title: "Ten years, as reported",
    body: "Income statement, balance sheet, and cash flow pulled straight from SEC XBRL filings — the figures as originally filed, each traceable to its accession number.",
  },
  {
    title: "Ratios computed, not scraped",
    body: "Margins, returns, leverage, and cash conversion are derived from the raw line items, so every number has a visible input trail.",
  },
  {
    title: "Charts built for slides",
    body: "Pick any line item or ratio, style it, and export a high-resolution PNG or vector SVG sized for a presentation.",
  },
];

export default function HomePage() {
  return (
    <div className="mx-auto max-w-3xl py-14">
      <h1 className="text-[32px] font-semibold leading-tight tracking-tight">
        Research any US public company.
      </h1>
      <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">
        A decade of as-reported financials from SEC EDGAR, the ratios that matter, and charts you can
        drop straight into a presentation.
      </p>

      <div className="mt-7">
        <SearchBox autoFocus large />
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="text-[12px] text-ink-faint">Try</span>
        {EXAMPLES.map((e) => (
          <Link
            key={e.ticker}
            href={`/company/${e.ticker}`}
            className="rounded border border-border bg-surface px-2.5 py-1 font-mono text-[12px] transition-colors hover:border-accent hover:text-accent"
          >
            {e.ticker}
          </Link>
        ))}
      </div>

      <div className="mt-14 grid gap-6 sm:grid-cols-3">
        {CAPABILITIES.map((c) => (
          <div key={c.title}>
            <h2 className="text-[13px] font-semibold">{c.title}</h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-ink-muted">{c.body}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
