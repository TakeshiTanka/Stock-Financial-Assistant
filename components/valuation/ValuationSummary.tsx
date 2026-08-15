import { formatCurrency, formatPercent, formatPrice } from "@/lib/format";
import type { DcfResult, ScenarioId } from "@/lib/valuation/types";

export interface ScenarioResult {
  id: ScenarioId;
  label: string;
  price: number | null;
  upside: number | null;
}

/**
 * The valuation conclusion, read as a matrix rather than a stack of cards.
 *
 * Price sits beside all three scenarios so the comparison the model exists to
 * support — what the market says against what each case implies — is a single
 * horizontal read. Bridge figures follow underneath in one muted line, since
 * they explain the result rather than being the result.
 */
export function ValuationSummary({
  result,
  scenarios,
  active,
  onSelect,
}: {
  result: DcfResult;
  scenarios: ScenarioResult[];
  active: ScenarioId;
  onSelect: (id: ScenarioId) => void;
}) {
  return (
    <section className="overflow-hidden rounded border border-border">
      <div className="grid grid-cols-2 gap-px bg-border sm:grid-cols-4">
        <div className="bg-raised px-4 py-3">
          <div className="text-[10px] font-medium uppercase tracking-wider text-ink-faint">
            Current
          </div>
          <div className="tabular mt-1 text-[22px] font-semibold leading-none">
            {formatPrice(result.currentPrice)}
          </div>
          <div className="mt-1.5 text-[10.5px] text-ink-faint">Market price</div>
        </div>

        {scenarios.map((scenario) => {
          const selected = scenario.id === active;
          return (
            <button
              key={scenario.id}
              type="button"
              onClick={() => onSelect(scenario.id)}
              aria-pressed={selected}
              className={`bg-raised px-4 py-3 text-left transition-colors ${
                selected ? "ring-1 ring-inset ring-accent" : "hover:bg-surface"
              }`}
            >
              <div
                className={`text-[10px] font-medium uppercase tracking-wider ${
                  selected ? "text-accent" : "text-ink-faint"
                }`}
              >
                {scenario.label}
              </div>
              <div className="tabular mt-1 text-[22px] font-semibold leading-none">
                {scenario.price === null ? "—" : formatPrice(scenario.price)}
              </div>
              <div
                className={`tabular mt-1.5 text-[10.5px] font-medium ${
                  scenario.upside === null
                    ? "text-ink-faint"
                    : scenario.upside >= 0
                      ? "text-positive"
                      : "text-negative"
                }`}
              >
                {scenario.upside === null
                  ? "no market price"
                  : `${scenario.upside >= 0 ? "+" : ""}${formatPercent(scenario.upside)}`}
              </div>
            </button>
          );
        })}
      </div>

      <dl className="flex flex-wrap gap-x-6 gap-y-1 border-t border-border bg-raised px-4 py-2 text-[11px]">
        <Figure label="Enterprise value" value={formatCurrency(result.enterpriseValue)} />
        <Figure label="Equity value" value={formatCurrency(result.equityValue)} />
        <Figure
          label={result.netDebt < 0 ? "Net cash" : "Net debt"}
          value={formatCurrency(Math.abs(result.netDebt))}
        />
        <Figure label="PV of forecast" value={formatCurrency(result.pvOfForecast)} />
        <Figure label="PV of terminal" value={formatCurrency(result.pvOfTerminalValue)} />
        <Figure
          label="Terminal share"
          value={formatPercent(result.terminalValueShare, 0)}
          tone={result.terminalDiagnostic.band === "high" ? "warning" : undefined}
        />
      </dl>
    </section>
  );
}

function Figure({ label, value, tone }: { label: string; value: string; tone?: "warning" }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt className="text-ink-faint">{label}</dt>
      <dd className={`tabular font-medium ${tone === "warning" ? "text-warning" : "text-ink"}`}>
        {value}
      </dd>
    </div>
  );
}
