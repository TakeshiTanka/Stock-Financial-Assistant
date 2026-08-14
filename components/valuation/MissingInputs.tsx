"use client";

import type { DcfWarning, MissingInput } from "@/lib/valuation/types";

/**
 * Explains why a model could not be built.
 *
 * Shown instead of a valuation, never alongside a partial one — a DCF with an
 * assumed-zero share count or an assumed-zero debt balance produces a confident
 * number that is wrong, which is worse than no number at all.
 */
export function MissingInputs({
  missing,
  warnings,
  companyName,
}: {
  missing: MissingInput[];
  warnings: DcfWarning[];
  companyName: string;
}) {
  return (
    <div className="space-y-4">
      {warnings.map((warning) => (
        <WarningBanner key={warning.code} warning={warning} />
      ))}

      <div className="rounded-lg border border-border bg-raised p-5">
        <h2 className="text-[15px] font-semibold">This model cannot be built</h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-ink-muted">
          {companyName} is missing {missing.length === 1 ? "an input" : "inputs"} the DCF requires.
          Rather than substituting zeros, which would produce a confident but meaningless valuation,
          the gaps are listed below.
        </p>

        <ul className="mt-4 space-y-3">
          {missing.map((item) => (
            <li key={item.field} className="border-l-2 border-negative pl-3">
              <div className="text-[13px] font-medium">{item.label}</div>
              <div className="mt-0.5 text-[12.5px] leading-relaxed text-ink-muted">{item.reason}</div>
              {item.lineItem && (
                <div className="mt-1 font-mono text-[11px] text-ink-faint">
                  missing line item: {item.lineItem}
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function WarningBanner({ warning }: { warning: DcfWarning }) {
  const styles =
    warning.severity === "severe"
      ? "border-negative/40 bg-negative/5 text-negative"
      : warning.severity === "caution"
        ? "border-border-strong bg-surface text-ink"
        : "border-border bg-surface text-ink-muted";

  const prefix =
    warning.severity === "severe" ? "Caution" : warning.severity === "caution" ? "Note" : "FYI";

  return (
    <div className={`rounded-lg border px-4 py-2.5 text-[12.5px] leading-relaxed ${styles}`}>
      <span className="font-semibold">{prefix}: </span>
      {warning.message}
    </div>
  );
}
