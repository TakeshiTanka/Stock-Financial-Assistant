import type { Metadata } from "next";
import Link from "next/link";
import { SearchBox } from "@/components/SearchBox";
import "./globals.css";

export const metadata: Metadata = {
  // A template so company pages read "AAPL — Equity Research" while the root
  // keeps its full name.
  title: {
    default: "Equity Research Platform",
    template: "%s · Equity Research",
  },
  description:
    "Ten years of as-reported SEC EDGAR financials for US public companies, with computed ratios, a five-year unlevered DCF, and presentation-ready charts. Every figure traceable to its filing.",
  applicationName: "Equity Research Platform",
  authors: [{ name: "Takeshi Tanaka" }],
  keywords: ["equity research", "SEC EDGAR", "XBRL", "DCF valuation", "financial statements"],
  openGraph: {
    title: "Equity Research Platform",
    description:
      "Ten years of as-reported SEC financials, computed ratios, DCF valuation, and presentation-ready charts.",
    type: "website",
  },
  // A public demo built on filings has nothing to gain from search indexing and
  // could be mistaken for an data vendor; keep it out of results.
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      {/*
        Browser extensions patch <body> before React hydrates — Grammarly adds
        data-gr-ext-installed and data-new-gr-c-s-check-loaded, password managers
        and dark-mode extensions add their own. The server HTML can't contain
        them, so React reports a hydration mismatch for attributes the app never
        set. This suppresses the warning for <body>'s own attributes only; it
        does not cascade to children, so genuine mismatches inside the app are
        still reported.
      */}
      <body className="min-h-screen" suppressHydrationWarning>
        <header className="sticky top-0 z-50 border-b border-border bg-canvas/90 backdrop-blur">
          <div className="mx-auto flex h-14 max-w-[1400px] items-center gap-6 px-5">
            <Link href="/" className="flex items-center gap-2.5 shrink-0">
              <span className="grid h-7 w-7 place-items-center rounded bg-accent text-[13px] font-bold text-white">
                E
              </span>
              <span className="text-[15px] font-semibold tracking-tight">Equity Research</span>
            </Link>
            <div className="flex-1 max-w-md">
              <SearchBox />
            </div>
            <nav className="ml-auto hidden items-center gap-5 text-[13px] text-ink-muted sm:flex">
              <Link href="/watchlist" className="hover:text-ink transition-colors">
                Watchlist
              </Link>
              <a
                href="https://www.sec.gov/edgar/searchedgar/companysearch"
                target="_blank"
                rel="noreferrer noopener"
                className="hover:text-ink transition-colors"
              >
                EDGAR
              </a>
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-[1400px] px-5 py-6">{children}</main>
        <footer className="mx-auto max-w-[1400px] px-5 pb-10 pt-4 text-[12px] text-ink-faint">
          Financial data sourced from SEC EDGAR XBRL company facts, shown as originally reported.
          Prices are delayed and supplementary. Not investment advice.
        </footer>
      </body>
    </html>
  );
}
