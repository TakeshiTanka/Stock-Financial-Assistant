"use client";

export default function CompanyError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-lg py-20 text-center">
      <h1 className="text-[20px] font-semibold">Couldn&apos;t load this company</h1>
      <p className="mt-2 text-[14px] leading-relaxed text-ink-muted">
        SEC EDGAR may be rate-limiting or briefly unavailable. The data is cached once loaded, so a
        retry usually succeeds.
      </p>
      <p className="mt-3 font-mono text-[11.5px] text-ink-faint">{error.message}</p>
      <button
        type="button"
        onClick={reset}
        className="mt-5 rounded border border-border bg-surface px-3 py-1.5 text-[13px] transition-colors hover:border-accent hover:text-accent"
      >
        Try again
      </button>
    </div>
  );
}
