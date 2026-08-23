"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function RootError({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    console.error("application_route_error", {
      name: error.name,
      digest: (error as Error & { digest?: string }).digest,
    });
  }, [error]);

  return (
    <div className="mx-auto max-w-md py-16">
      <h1 className="text-[18px] font-semibold">Research page unavailable</h1>
      <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">
        The application could not complete this request. No financial estimate has been substituted.
      </p>
      <div className="mt-5 flex items-center gap-4">
        <button
          type="button"
          onClick={reset}
          className="rounded border border-accent bg-accent px-3 py-1.5 text-[12.5px] font-medium text-white"
        >
          Try again
        </button>
        <Link href="/" className="text-[12.5px] font-medium text-accent hover:underline">
          Return home
        </Link>
      </div>
    </div>
  );
}
