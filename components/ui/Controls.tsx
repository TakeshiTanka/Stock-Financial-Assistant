"use client";

/**
 * Shared form controls.
 *
 * Extracted from ChartStudio so the valuation module reuses the same widgets
 * rather than growing a second, slightly different set. Behavior is unchanged
 * from the originals.
 */

export function Segmented({
  options,
  value,
  onChange,
  label,
}: {
  options: Array<{ id: string; label: string }>;
  value: string;
  onChange: (id: string) => void;
  label?: string;
}) {
  return (
    <div className="inline-flex rounded border border-border bg-surface p-0.5" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={`rounded px-2 py-1 transition-colors ${
            value === o.id ? "bg-raised font-medium text-ink shadow-sm" : "text-ink-muted"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (id: string) => void;
  options: Array<{ id: string; label: string }>;
}) {
  return (
    <label className="flex items-center gap-1.5 text-ink-muted">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded border border-border bg-surface px-2 py-1 text-ink outline-none focus:border-accent"
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Button({
  children,
  onClick,
  primary,
}: {
  children: React.ReactNode;
  onClick: () => void;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded border px-3 py-1.5 text-[12.5px] font-medium transition-colors ${
        primary
          ? "border-accent bg-accent text-white hover:opacity-90"
          : "border-border bg-surface text-ink hover:border-border-strong"
      }`}
    >
      {children}
    </button>
  );
}

/**
 * Percentage input.
 *
 * The engine works in decimals while analysts type percentages, so the
 * conversion is confined to this component — nothing downstream sees 8.5 and
 * has to guess whether it means 8.5% or 850%.
 */
export function PercentInput({
  value,
  onChange,
  step = 0.1,
  disabled,
  title,
  ariaLabel,
}: {
  /** Decimal, e.g. 0.085. */
  value: number;
  /** Receives a decimal. */
  onChange: (value: number) => void;
  step?: number;
  disabled?: boolean;
  title?: string;
  ariaLabel?: string;
}) {
  return (
    <div className="relative">
      <input
        type="number"
        inputMode="decimal"
        step={step}
        disabled={disabled}
        title={title}
        aria-label={ariaLabel}
        value={Number((value * 100).toFixed(2))}
        onChange={(e) => {
          const next = Number(e.target.value);
          if (Number.isFinite(next)) onChange(next / 100);
        }}
        className="tabular w-full rounded border border-border bg-surface py-1 pl-2 pr-5 text-right text-[12.5px] text-ink outline-none focus:border-accent disabled:opacity-50"
      />
      <span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-[11px] text-ink-faint">
        %
      </span>
    </div>
  );
}
