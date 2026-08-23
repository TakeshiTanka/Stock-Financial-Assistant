import { formatDate } from "@/lib/format";
import {
  SOURCE_LABELS,
  provenanceQualityDescription,
  provenanceQualityLabel,
  type CalculationLineage,
  type ProvenanceEntry,
  type SplitAdjustmentProvenance,
} from "@/lib/provenance";

/**
 * The contents of an open provenance panel.
 *
 * Every table that shows a financial number resolves to one of these bodies, so
 * statements, ratios and valuation all explain themselves the same way. They
 * are server-renderable; the interaction that opens them lives in
 * `ProvenanceSurface`, one instance per page rather than one per cell.
 *
 * A record is either a reported fact or a calculation with its inputs, and the
 * two are told apart by which the endpoint returned.
 */
export function ProvenanceBody({
  detail,
}: {
  detail: { entry?: ProvenanceEntry; lineage?: CalculationLineage };
}) {
  if (detail.lineage) return <LineageBody lineage={detail.lineage} />;
  if (detail.entry) return <EntryBody entry={detail.entry} />;
  return <p className="text-[12px] text-ink-muted">No source record for this cell.</p>;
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
      title={provenanceQualityDescription(entry)}
    >
      {provenanceQualityLabel(entry)}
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
          Open filing on EDGAR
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
          {lineage.inputs.map((input, index) => (
            <div key={`${input.metric}-${input.lineItem}-${input.period}-${index}`} className="text-[11.5px]">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-ink-muted">{input.metric}</span>
                <span className="tabular font-medium">
                  {input.splitAdjustment?.adjustedFormatted ?? input.formatted}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-ink-faint">
                {input.period && <span>{input.period}</span>}
                {input.form && <span>{input.form}</span>}
                {input.concept && <span className="font-mono">{input.concept}</span>}
                <span title={provenanceQualityDescription(input)}>
                  {provenanceQualityLabel(input)}
                </span>
              </div>
              {input.splitAdjustment && (
                <SplitAdjustmentDetail adjustment={input.splitAdjustment} />
              )}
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

function SplitAdjustmentDetail({
  adjustment,
}: {
  adjustment: SplitAdjustmentProvenance;
}) {
  if (adjustment.status === "unavailable") {
    return (
      <p className="mt-1 border-l-2 border-border pl-2 text-[10.5px] text-ink-faint">
        Split history unavailable; value remains as reported.
      </p>
    );
  }

  if (adjustment.status === "noAdjustment") {
    return (
      <p className="mt-1 border-l-2 border-border pl-2 text-[10.5px] text-ink-faint">
        No split after {formatDate(adjustment.asOf)}; value remains on the current share basis.
      </p>
    );
  }

  const symbol = adjustment.operation === "multiply" ? "×" : "÷";

  return (
    <div className="mt-1 border-l-2 border-accent/40 pl-2 text-[10.5px] text-ink-faint">
      <div className="flex flex-wrap gap-x-1">
        <span>As reported {adjustment.reportedFormatted}</span>
        <span>
          {symbol} {adjustment.factor.toLocaleString("en-US")}
        </span>
        <span>= split adjusted {adjustment.adjustedFormatted}</span>
      </div>
      {adjustment.splits.map((split) => (
        <div key={`${split.date}-${split.factor}`}>
          {split.numerator}-for-{split.denominator} effective {formatDate(split.date)} · {split.source}
        </div>
      ))}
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
