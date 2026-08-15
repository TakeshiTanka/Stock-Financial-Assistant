"use client";

import { useState } from "react";
import type { DcfWarning, MissingInput } from "@/lib/valuation/types";

/**
 * Shown instead of a valuation, never alongside a partial one.
 *
 * A DCF built on an assumed share count or debt balance produces a confident
 * wrong number, which is worse than no number. The headline states what is
 * unavailable in plain terms; the resolver's own explanation and the underlying
 * concept sit behind a disclosure, since a raw line-item name is a diagnostic
 * rather than an answer.
 */
export function MissingInputs({
  missing,
  warnings,
}: {
  missing: MissingInput[];
  warnings: DcfWarning[];
  companyName?: string;
}) {
  const [showDetail, setShowDetail] = useState(false);
  const primary = missing[0];

  return (
    <div className="space-y-3">
      {warnings.map((warning) => (
        <WarningBanner key={warning.code} warning={warning} />
      ))}

      <section className="rounded border border-border bg-raised px-4 py-3.5">
        <h2 className="text-[13px] font-semibold">DCF unavailable</h2>
        <p className="mt-1 max-w-xl text-[12.5px] leading-relaxed text-ink-muted">
          {primary?.reason ?? "A required input could not be resolved from the latest filings."}
        </p>

        {missing.length > 1 && (
          <p className="mt-1.5 text-[11.5px] text-ink-faint">
            {missing.length - 1} further input{missing.length === 2 ? "" : "s"} also unresolved.
          </p>
        )}

        <button
          type="button"
          onClick={() => setShowDetail((v) => !v)}
          aria-expanded={showDetail}
          className="mt-3 text-[12px] text-accent transition-opacity hover:opacity-80"
        >
          {showDetail ? "Hide diagnostics" : "View diagnostics"}
        </button>

        {showDetail && (
          <dl className="mt-3 space-y-2.5 border-t border-border pt-3">
            {missing.map((item) => (
              <div key={item.field}>
                <dt className="text-[12px] font-medium">{item.label}</dt>
                <dd className="mt-0.5 text-[11.5px] leading-relaxed text-ink-muted">
                  {item.reason}
                  {item.lineItem && (
                    <span className="ml-1 font-mono text-[10.5px] text-ink-faint">
                      ({item.lineItem})
                    </span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </section>
    </div>
  );
}

export function WarningBanner({ warning }: { warning: DcfWarning }) {
  const styles =
    warning.severity === "severe"
      ? "border-negative/30 bg-negative/5 text-negative"
      : warning.severity === "caution"
        ? "border-warning/30 bg-warning/5 text-warning"
        : "border-border bg-surface text-ink-muted";

  return (
    <div className={`rounded border px-3 py-2 text-[11.5px] leading-relaxed ${styles}`}>
      {warning.message}
    </div>
  );
}
