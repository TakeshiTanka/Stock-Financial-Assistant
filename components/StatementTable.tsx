import { ProvenanceCell } from "@/components/provenance/ProvenanceDetail";
import { formatLineItem } from "@/lib/format";
import { fromFact } from "@/lib/provenance";
import { conceptsFor } from "@/lib/sec/concepts";
import type { Financials, Statement } from "@/lib/types";

/**
 * Renders one financial statement across periods.
 *
 * Every cell shows the value as originally reported; the `title` attribute
 * exposes the XBRL tag and source form so any figure can be traced back to the
 * filing it came from. Values we computed rather than read are marked.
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
  const cik = financials.profile.cik;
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
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr className="border-b border-border bg-surface">
            <th className="sticky-col min-w-[220px] px-3 py-2 text-left font-medium">Line Item</th>
            {periods.map((p) => (
              <th key={p.key} className="tabular min-w-[104px] px-3 py-2 text-right font-medium">
                {basis === "annual" ? `FY${p.fiscalYear}` : p.key}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ concept, cells }) => (
            <tr
              key={concept.key}
              className={`border-b border-border last:border-0 ${
                concept.emphasis ? "font-semibold" : ""
              }`}
            >
              <td
                className="sticky-col px-3 py-1.5"
                style={{ paddingLeft: 12 + (concept.depth ?? 0) * 14 }}
              >
                {concept.label}
              </td>
              {cells.map((cell, i) => (
                <td key={i} className="tabular px-3 py-1.5 text-right">
                  <ProvenanceCell
                    formatted={formatLineItem(cell?.value, concept.unit)}
                    entry={fromFact(concept.label, cell ?? undefined, {
                      formatted: formatLineItem(cell?.value, concept.unit),
                      unit:
                        concept.unit === "USD/shares"
                          ? "perShare"
                          : concept.unit === "shares"
                            ? "shares"
                            : "USD",
                      lineItem: concept.key,
                      period: periods[i],
                      periodLabel:
                        basis === "annual" ? `FY${periods[i].fiscalYear}` : periods[i].key,
                      cik,
                    })}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
