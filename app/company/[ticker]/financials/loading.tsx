import { TableSkeleton } from "@/components/Skeleton";

/**
 * Shown while the statements are being assembled.
 *
 * Three tables at the real dimensions — ten fiscal years across, and roughly
 * the row counts the income statement, balance sheet and cash flow actually
 * have — so the page does not reflow when the figures arrive.
 */
export default function Loading() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div className="h-[30px] w-[152px] animate-pulse rounded border border-border bg-surface" />
        <div className="h-3 w-[340px] animate-pulse rounded bg-border/60" />
      </div>
      <TableSkeleton label="Income Statement" rows={13} columns={10} />
      <TableSkeleton label="Balance Sheet" rows={14} columns={10} />
      <TableSkeleton label="Cash Flow" rows={8} columns={10} />
    </div>
  );
}
