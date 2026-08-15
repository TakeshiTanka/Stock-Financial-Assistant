import { TableSkeleton } from "@/components/Skeleton";

/** Shown while the capital-allocation history is being resolved. */
export default function Loading() {
  return (
    <div className="space-y-8">
      <div className="h-8 w-full max-w-[600px] animate-pulse rounded bg-border/60" />
      <TableSkeleton label="Capital Allocation" rows={7} columns={10} />
      <TableSkeleton label="Intensity and Yield" rows={3} columns={10} />
      <TableSkeleton label="Share Count" rows={3} columns={10} />
    </div>
  );
}
