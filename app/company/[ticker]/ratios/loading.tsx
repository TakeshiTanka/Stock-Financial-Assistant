import { TableSkeleton } from "@/components/Skeleton";

/**
 * Shown while the ratio series are being computed.
 *
 * One block per metric group, at the group sizes the page actually renders.
 */
export default function Loading() {
  return (
    <div className="space-y-6">
      <div className="h-8 w-full max-w-[620px] animate-pulse rounded bg-border/60" />
      <TableSkeleton label="Profitability" rows={6} columns={10} />
      <TableSkeleton label="Growth" rows={4} columns={10} />
      <TableSkeleton label="Returns" rows={4} columns={10} />
      <TableSkeleton label="Cash Flow" rows={4} columns={10} />
      <TableSkeleton label="Liquidity & Leverage" rows={5} columns={10} />
      <TableSkeleton label="Per Share" rows={3} columns={10} />
    </div>
  );
}
