import { SearchBox } from "@/components/SearchBox";

/**
 * Root not-found boundary.
 *
 * This handles unknown tickers as well as unknown URLs: the company layout calls
 * `notFound()` when SEC has no filer or no XBRL data, and a `notFound()` raised
 * inside a layout escalates past that segment to here.
 */
export default function NotFound() {
  return (
    <div className="mx-auto max-w-lg py-20 text-center">
      <h1 className="text-[20px] font-semibold">Nothing found here</h1>
      <p className="mt-2 text-[14px] leading-relaxed text-ink-muted">
        That page doesn&apos;t exist, or the ticker isn&apos;t in SEC EDGAR. This platform covers
        US-listed companies that file XBRL financial data with the SEC — foreign issuers filing only
        20-F, delisted names, and most ETFs and funds won&apos;t appear.
      </p>
      <div className="mt-6">
        <SearchBox large />
      </div>
    </div>
  );
}
