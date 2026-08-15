"use client";

import { useEffect, useRef, useState } from "react";
import { formatDate } from "@/lib/format";
import {
  QUALITY_DESCRIPTIONS,
  QUALITY_LABELS,
  QUALITY_MARKS,
  SOURCE_LABELS,
  type CalculationLineage,
  type ProvenanceEntry,
  type QualityStatus,
} from "@/lib/provenance";

/**
 * The one provenance surface.
 *
 * Every table that shows a financial number uses this, so statements, ratios
 * and valuation all explain themselves the same way.
 *
 * The record is fetched when the cell is opened rather than embedded in the
 * page. Statement and ratio tables render hundreds of cells; shipping each
 * one's audit trail up front cost 600KB on ratios and 443KB on financials, for
 * detail almost none of which is ever viewed. Cells now carry identifiers only.
 */
export function ProvenanceCell({
  formatted,
  quality,
  query,
}: {
  formatted: string;
  /** Known without a fetch, so the cell can show its marker immediately. */
  quality: QualityStatus;
  /** Identifies the cell to the provenance endpoint. */
  query: { ticker: string; period: string; item?: string; metric?: string };
}) {
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<{ entry?: ProvenanceEntry; lineage?: CalculationLineage } | null>(
    null,
  );
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function toggle() {
    const next = !open;
    setOpen(next);
    // Fetched once per cell and kept for the life of the page.
    if (!next || detail || failed) return;

    const params = new URLSearchParams({ ticker: query.ticker, period: query.period });
    if (query.item) params.set("item", query.item);
    if (query.metric) params.set("metric", query.metric);

    try {
      const res = await fetch(`/api/provenance?${params}`);
      if (!res.ok) throw new Error(String(res.status));
      setDetail(await res.json());
    } catch {
      setFailed(true);
    }
  }

  const mark = QUALITY_MARKS[quality];

  return (
    <span ref={ref} className="relative inline-block">
      <button
        type="button"
        onClick={toggle}
        title="Show where this number came from"
        className={`tabular cursor-pointer underline decoration-dotted decoration-border-strong underline-offset-4 hover:decoration-accent ${
          open ? "text-accent" : ""
        }`}
      >
        {formatted}
        {mark && <span className="ml-0.5 align-super text-[9px] text-ink-faint">{mark}</span>}
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-1 w-[330px] rounded-lg border border-border bg-raised p-3 text-left shadow-lg">
          {failed ? (
            <p className="text-[12px] text-ink-muted">Could not load the source record.</p>
          ) : !detail ? (
            <p className="text-[12px] text-ink-muted">Loading source…</p>
          ) : detail.lineage ? (
            <LineageBody lineage={detail.lineage} />
          ) : detail.entry ? (
            <EntryBody entry={detail.entry} />
          ) : null}
        </div>
      )}
    </span>
  );
}

function QualityBadge({ entry }: { entry: ProvenanceEntry }) {
  const tone =
    entry.quality === "directReported"
      ? "bg-surface text-ink-muted"
      : entry.quality === "missing"
        ? "bg-negative/10 text-negative"
        : "bg-accent-soft text-accent";

  return (
    <span
      className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${tone}`}
      title={QUALITY_DESCRIPTIONS[entry.quality]}
    >
      {QUALITY_LABELS[entry.quality]}
    </span>
  );
}

function EntryBody({ entry }: { entry: ProvenanceEntry }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[12.5px] font-semibold">{entry.metric}</span>
        <QualityBadge entry={entry} />
      </div>

      <div className="tabular mt-1 text-[17px] font-semibold">{entry.formatted}</div>
      {entry.value !== null && (
        <div className="tabular text-[11px] text-ink-faint">
          {entry.value.toLocaleString("en-US")} {entry.unit === "USD" ? "USD" : entry.unit}
        </div>
      )}

      <dl className="mt-2.5 space-y-1 border-t border-border pt-2 text-[11.5px]">
        <Field label="Source" value={SOURCE_LABELS[entry.source]} />
        <Field label="Fiscal period" value={entry.period} />
        {entry.periodStart && <Field label="Period start" value={formatDate(entry.periodStart)} />}
        <Field label="Period end" value={entry.periodEnd ? formatDate(entry.periodEnd) : undefined} />
        <Field label="Form" value={entry.form} />
        <Field label="Filed" value={entry.filed ? formatDate(entry.filed) : undefined} />
        <Field label="Accession" value={entry.accession} mono />
        <Field label="XBRL concept" value={entry.concept} mono />
        <Field label="Resolver" value={entry.resolverStrategy} />
        {entry.derivation && <Field label="Derivation" value={entry.derivation} mono />}
      </dl>

      {entry.filingUrl && (
        <a
          href={entry.filingUrl}
          target="_blank"
          rel="noreferrer noopener"
          className="mt-2 inline-block text-[11.5px] text-accent hover:underline"
        >
          Open filing on EDGAR ↗
        </a>
      )}
    </div>
  );
}

function LineageBody({ lineage }: { lineage: CalculationLineage }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[12.5px] font-semibold">{lineage.metric}</span>
        <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent">
          Calculated
        </span>
      </div>

      {/* The formula text comes from the metric definition, never restated here. */}
      <div className="mt-1 text-[11.5px] text-ink-muted">{lineage.formula}</div>

      <div className="tabular mt-1.5 text-[17px] font-semibold">{lineage.formatted}</div>

      {lineage.inputs.length > 0 ? (
        <div className="mt-2.5 space-y-2 border-t border-border pt-2">
          {lineage.inputs.map((input) => (
            <div key={`${input.lineItem}-${input.period}`} className="text-[11.5px]">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-ink-muted">{input.metric}</span>
                <span className="tabular font-medium">{input.formatted}</span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-ink-faint">
                {input.period && <span>{input.period}</span>}
                {input.form && <span>{input.form}</span>}
                {input.concept && <span className="font-mono">{input.concept}</span>}
                <span title={QUALITY_DESCRIPTIONS[input.quality]}>
                  {QUALITY_LABELS[input.quality]}
                </span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-2 border-t border-border pt-2 text-[11.5px] text-ink-muted">
          No inputs resolved for this period, so the metric could not be calculated.
        </p>
      )}

      {lineage.periodMismatch && (
        <p className="mt-2 rounded bg-negative/5 px-2 py-1 text-[11px] text-negative">
          Inputs span more than one fiscal period: {lineage.periods.join(", ")}.
        </p>
      )}
    </div>
  );
}

function Field({ label, value, mono }: { label: string; value?: string; mono?: boolean }) {
  if (!value) return null;
  return (
    <div className="flex justify-between gap-3">
      <dt className="shrink-0 text-ink-faint">{label}</dt>
      <dd className={`text-right ${mono ? "font-mono text-[10.5px]" : ""}`}>{value}</dd>
    </div>
  );
}
