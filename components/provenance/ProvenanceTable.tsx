/**
 * Server-rendered financial cells with one shared interaction layer.
 *
 * The tables here render several hundred cells each, and every one of them can
 * be opened to show where its number came from. The obvious construction — make
 * the cell a client component — costs a module reference and a serialized props
 * object per cell in the RSC payload. Measured on Apple: 380 cells carrying
 * `formatted`, `quality` and a `query` object that repeated the ticker 380
 * times, for 120KB of flight payload on Financials and 94KB on Ratios.
 *
 * So the cell is plain server-rendered markup and carries no props at all. What
 * identifies it is its position: the row states which line item or metric it
 * is, the table states the periods its columns correspond to, and a single
 * client component per page reads both off the DOM when a cell is clicked.
 * Provenance is unchanged — every cell is still openable and still fetches the
 * full record on demand — but the per-cell cost is the number itself.
 */

import { ProvenanceSurface } from "@/components/provenance/ProvenanceSurface";
import { QUALITY_MARKS, type QualityStatus } from "@/lib/provenance";

/** What a table's cells resolve to when opened. */
type CellKind = "item" | "metric" | "historical" | "quarterlyMetric";

/**
 * One value cell.
 *
 * Server-only. The quality marker is emitted as a data attribute and drawn by
 * CSS rather than a nested element, so an annotated cell costs a few characters
 * rather than a whole extra node in the payload.
 */
export function ValueCell({
  formatted,
  quality,
  mark,
}: {
  formatted: string;
  quality: QualityStatus;
  mark?: string;
}) {
  const resolvedMark = mark ?? QUALITY_MARKS[quality];
  return (
    <td className="pv-cell tabular px-3 py-1 text-right" data-pv-mark={resolvedMark || undefined}>
      {formatted}
    </td>
  );
}

/**
 * Enables provenance for every cell on a page.
 *
 * Rendered once, anywhere in the page. It wraps nothing and renders nothing
 * until a cell is opened — the tables stay plain server output and never pass
 * through a client boundary. `ticker` lives here rather than on every cell.
 */
export function ProvenanceScope({ ticker }: { ticker: string }) {
  return <ProvenanceSurface ticker={ticker} />;
}

/**
 * Attributes that let the shared layer identify the cells in a row.
 *
 * Applied to `<tr>`, so the cost is paid once per row rather than once per
 * cell — ten periods of Apple revenue carry one `revenue` key between them.
 */
export function rowAttrs(key: string, kind?: CellKind) {
  return { "data-pv-row": key, "data-pv-kind": kind };
}

/**
 * Explicit cell identity for cross-company tables whose columns are metrics,
 * not periods. The delegated surface remains one client component per page.
 */
export function cellAttrs(key: string, kind: CellKind, period: string, ticker: string) {
  return {
    "data-pv-row": key,
    "data-pv-kind": kind,
    "data-pv-period": period,
    "data-pv-ticker": ticker,
  };
}

/**
 * Attributes that tell the shared layer which period each column is.
 *
 * Applied to `<table>`. Period keys are joined rather than repeated per cell;
 * the layer maps a clicked cell's column index onto this list.
 */
export function tableAttrs(kind: CellKind, periodKeys: string[]) {
  return { "data-pv-kind": kind, "data-pv-periods": periodKeys.join(",") };
}
