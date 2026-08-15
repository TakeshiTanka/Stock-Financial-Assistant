"use client";

import { useEffect, useState } from "react";

/**
 * Company route error boundary.
 *
 * The technical message is logged for diagnosis and kept behind a disclosure
 * rather than printed as the primary text. A raw exception string is not an
 * explanation to a reader, and framework messages can carry internal paths and
 * identifiers that mean nothing outside the codebase.
 */
export default function CompanyError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [showDetail, setShowDetail] = useState(false);

  useEffect(() => {
    console.error("Company page failed to render:", error);
  }, [error]);

  return (
    <div className="mx-auto max-w-md py-16">
      <h1 className="text-[15px] font-semibold">Company data unavailable</h1>
      <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">
        SEC EDGAR could not be reached, or returned data this page could not read. Filings are
        cached once loaded, so retrying usually succeeds.
      </p>

      <div className="mt-5 flex items-center gap-3">
        <button
          type="button"
          onClick={reset}
          className="rounded border border-accent bg-accent px-3 py-1.5 text-[12.5px] font-medium text-white transition-opacity hover:opacity-90"
        >
          Try again
        </button>
        <button
          type="button"
          onClick={() => setShowDetail((v) => !v)}
          aria-expanded={showDetail}
          className="text-[12px] text-ink-muted transition-colors hover:text-ink"
        >
          {showDetail ? "Hide diagnostics" : "View diagnostics"}
        </button>
      </div>

      {showDetail && (
        <dl className="mt-4 space-y-1 rounded border border-border bg-surface px-3 py-2 text-[11.5px]">
          <div className="flex gap-2">
            <dt className="shrink-0 text-ink-faint">Error</dt>
            <dd className="font-mono break-all">{error.message || "unspecified"}</dd>
          </div>
          {error.digest && (
            <div className="flex gap-2">
              <dt className="shrink-0 text-ink-faint">Digest</dt>
              <dd className="font-mono">{error.digest}</dd>
            </div>
          )}
        </dl>
      )}
    </div>
  );
}
