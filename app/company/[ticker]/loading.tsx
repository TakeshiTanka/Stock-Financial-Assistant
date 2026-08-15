import { CompanyHeaderSkeleton } from "@/components/Skeleton";

/**
 * Shown while a company's data is fetched for the first time.
 *
 * Covers the gap on a cold navigation, when the SEC request has to complete
 * before anything can render. Warm navigations resolve from cache fast enough
 * that this is rarely seen.
 */
export default function Loading() {
  return (
    <div className="space-y-6">
      <CompanyHeaderSkeleton />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="space-y-2 rounded border border-border p-3">
            <div className="h-2.5 w-20 animate-pulse rounded bg-border/60" />
            <div className="h-5 w-24 animate-pulse rounded bg-border/60" />
          </div>
        ))}
      </div>
      <div className="h-[260px] animate-pulse rounded border border-border bg-border/20" />
    </div>
  );
}
