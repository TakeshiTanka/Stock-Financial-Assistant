/**
 * Structural placeholders shown while a route's data is being fetched.
 *
 * These deliberately show no numbers. A skeleton that renders plausible-looking
 * figures is worse than a blank screen on a financial page: for the moment
 * before real data arrives it is indistinguishable from a filing, and a reader
 * who glances away and back cannot tell which they are looking at. Grey blocks
 * cannot be mistaken for data.
 *
 * They are sized from the same measurements as the real tables so the layout
 * does not jump when values replace them.
 */

/** One neutral block. Pulse is slow enough to read as "waiting", not "alarm". */
function Bar({ className = "", style }: { className?: string; style?: React.CSSProperties }) {
  return <div className={`animate-pulse rounded bg-border/60 ${className}`} style={style} />;
}

/**
 * A financial table: header row, label column, and value cells.
 *
 * `rows` and `columns` match the real table's dimensions so the reserved space
 * is right.
 */
export function TableSkeleton({
  rows = 12,
  columns = 10,
  label,
}: {
  rows?: number;
  columns?: number;
  label?: string;
}) {
  return (
    <section>
      {label && (
        <h2 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
          {label}
        </h2>
      )}
      <div className="overflow-hidden rounded border border-border">
        <div className="flex items-center gap-3 border-b border-border bg-surface px-3 py-[7px]">
          <Bar className="h-3 w-[188px]" />
          {Array.from({ length: columns }, (_, i) => (
            <Bar key={i} className="h-3 flex-1" />
          ))}
        </div>
        {Array.from({ length: rows }, (_, r) => (
          <div key={r} className="flex items-center gap-3 border-t border-border/50 px-3 py-[7px]">
            {/* Varying label widths so the column reads as text, not a bar chart. */}
            <Bar className="h-3" style={{ width: `${120 + ((r * 37) % 68)}px` }} />
            {Array.from({ length: columns }, (_, c) => (
              <Bar key={c} className="h-3 flex-1" />
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

/** The company header strip: name, ticker, and the price and size statistics. */
export function CompanyHeaderSkeleton() {
  return (
    <div className="border-b border-border pb-3">
      <Bar className="h-5 w-64" />
      <div className="mt-2.5 flex flex-wrap gap-x-8 gap-y-2">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="space-y-1.5">
            <Bar className="h-2.5 w-16" />
            <Bar className="h-3.5 w-20" />
          </div>
        ))}
      </div>
    </div>
  );
}
