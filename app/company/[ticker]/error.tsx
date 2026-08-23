"use client";

import { useEffect } from "react";

/**
 * Company route error boundary.
 *
 * Technical detail stays in server/operator logs. Public error text must never
 * contain an upstream URL, local path, stack trace, or raw exception message.
 */
export default function CompanyError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("company_route_error", {
      name: error.name,
      digest: error.digest,
    });
  }, [error]);

  return (
    <div className="mx-auto max-w-md py-16">
      <h1 className="text-[15px] font-semibold">Company data unavailable</h1>
      <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">
        Financial data is temporarily unavailable. Existing cached research remains available when
        possible; otherwise, retry after a short interval.
      </p>

      <div className="mt-5">
        <button
          type="button"
          onClick={reset}
          className="rounded border border-accent bg-accent px-3 py-1.5 text-[12.5px] font-medium text-white transition-opacity hover:opacity-90"
        >
          Try again
        </button>
      </div>
    </div>
  );
}
