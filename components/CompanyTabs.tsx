"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { segment: "", label: "Overview" },
  { segment: "financials", label: "Financials" },
  { segment: "ratios", label: "Ratios" },
  { segment: "capital", label: "Capital Allocation" },
  { segment: "valuation", label: "Valuation" },
  { segment: "valuation-history", label: "Valuation History" },
  { segment: "comps", label: "Comps" },
  { segment: "charts", label: "Chart Studio" },
  { segment: "filings", label: "Filings" },
  { segment: "tear-sheet", label: "Tear Sheet" },
  { segment: "presentation", label: "Presentation" },
];

export function CompanyTabs({ ticker }: { ticker: string }) {
  const pathname = usePathname();
  const base = `/company/${ticker}`;

  return (
    <nav
      className="company-chrome scrollbar-none flex gap-0.5 overflow-x-auto border-b border-border"
      aria-label="Company research sections"
    >
      {TABS.map((tab) => {
        const href = tab.segment ? `${base}/${tab.segment}` : base;
        const active = tab.segment
          ? pathname.startsWith(href)
          : pathname === base || pathname === `${base}/`;
        return (
          <Link
            key={tab.label}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`-mb-px border-b-2 px-2.5 py-2 text-[12.5px] transition-colors ${
              active
                ? "border-accent font-semibold text-ink"
                : "border-transparent font-medium text-ink-muted hover:border-border-strong hover:text-ink"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
