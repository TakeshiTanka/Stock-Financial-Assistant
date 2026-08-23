import type { Metadata } from "next";
import Link from "next/link";
import { SearchBox } from "@/components/SearchBox";
import "./globals.css";

const deploymentHost =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : "http://127.0.0.1:3000");

export const metadata: Metadata = {
  metadataBase: new URL(deploymentHost),
  // Company routes provide section-specific titles; the product name is added
  // consistently by this template.
  title: {
    default: "Financial Analysis Platform",
    template: "%s · Equity Research",
  },
  description:
    "Institutional-style SEC financial analysis with canonical metrics, filing provenance, DCF valuation, tear sheets, and research presentations.",
  applicationName: "Financial Analysis Platform",
  keywords: ["equity research", "SEC EDGAR", "XBRL", "DCF valuation", "financial statements"],
  openGraph: {
    title: "Financial Analysis Platform",
    description:
      "SEC financial statements, canonical ratios, DCF valuation, filing provenance, tear sheets, and research presentations.",
    type: "website",
  },
  robots: { index: true, follow: true },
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
        <header className="app-chrome sticky top-0 z-50 border-b border-border bg-canvas/90 backdrop-blur">
          <div className="mx-auto flex h-14 max-w-[1400px] items-center gap-6 px-5">
            <Link href="/" className="flex shrink-0 items-center gap-2.5" aria-label="Financial Analysis Platform home">
              <span className="grid h-7 w-7 place-items-center rounded bg-accent text-[13px] font-bold text-white">
                E
              </span>
              <span className="text-[15px] font-semibold">Equity Research</span>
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
        <main className="app-main mx-auto max-w-[1400px] px-5 py-6">{children}</main>
        <footer className="app-chrome mx-auto max-w-[1400px] px-5 pb-10 pt-4 text-[12px] text-ink-faint">
          Financial data sourced from SEC EDGAR XBRL company facts, shown as originally reported.
          Prices are delayed and supplementary. Not investment advice.
        </footer>
      </body>
    </html>
  );
}
