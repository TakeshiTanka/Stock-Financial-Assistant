import { ValueCell, rowAttrs, tableAttrs } from "@/components/provenance/ProvenanceTable";
import { formatLineItem } from "@/lib/format";
import { resolveQuality } from "@/lib/provenance";
import { conceptsFor } from "@/lib/sec/concepts";
import type { Financials, Statement } from "@/lib/types";

/**
 * Renders one financial statement across periods, exactly as reported.
 *
 * Nothing here is adjusted or restated — this is the filing. Analytical
 * restatements such as the split-adjusted share basis belong to the ratio and
 * chart layers, which are explicit about being derived.
 *
 * Every cell is openable for its source; the identifiers that make that
 * possible are carried by the row and the table rather than by each cell.
 */
export function StatementTable({
  financials,
  statement,
  basis,
  limit,
}: {
  financials: Financials;
  statement: Statement;
  basis: "annual" | "quarterly";
  limit: number;
}) {
  const periods = (basis === "annual" ? financials.annual : financials.quarterly).slice(-limit);
  const concepts = conceptsFor(statement);
  const prefix = basis === "annual" ? "" : "Q:";

  const rows = concepts
    .map((concept) => ({
      concept,
      cells: periods.map((p) => financials.facts[concept.key]?.[`${prefix}${p.key}`] ?? null),
    }))
    .filter((row) => row.cells.some((c) => c !== null));

  if (!rows.length) {
    return (
      <p className="rounded-lg border border-border bg-surface px-4 py-6 text-center text-[13px] text-ink-muted">
        No {statement} statement data available for this company.
      </p>
    );
  }

  return (
    <div className="max-h-[calc(100vh-16rem)] overflow-auto rounded border border-border">
      <table
        className="w-full border-collapse text-[12.5px]"
        {...tableAttrs(
          "item",
          periods.map((p) => `${prefix}${p.key}`),
        )}
      >
        <thead className="sticky-head">
          <tr className="border-b border-border">
            <th className="sticky-col min-w-[200px] px-3 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              Line Item
            </th>
            {periods.map((p) => (
              <th
                key={p.key}
                className="tabular min-w-[96px] px-3 py-1.5 text-right text-[11px] font-semibold uppercase tracking-wider text-ink-muted"
              >
                {basis === "annual" ? `FY${p.fiscalYear}` : p.key}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ concept, cells }) => (
            <tr
              key={concept.key}
              {...rowAttrs(concept.key)}
              className={`data-row ${
                concept.emphasis
                  ? "border-t border-border-strong font-semibold"
                  : "border-t border-border/50"
              }`}
            >
              <td
                className={`sticky-col py-1 pr-3 ${concept.depth ? "text-ink-secondary" : ""}`}
                style={{ paddingLeft: 12 + (concept.depth ?? 0) * 14 }}
              >
                {concept.label}
              </td>
              {cells.map((cell, i) => (
                <ValueCell
                  key={i}
                  formatted={formatLineItem(cell?.value, concept.unit)}
                  quality={resolveQuality(concept.key, cell ?? undefined).quality}
                />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
