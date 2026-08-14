"use client";

import { formatCurrency, formatPercent, formatPrice } from "@/lib/format";
import type { DcfResult } from "@/lib/valuation/types";

/** Headline outputs: what the model concludes and how far it sits from the market. */
export function ValuationSummary({ result }: { result: DcfResult }) {
  const { upside, impliedSharePrice, currentPrice } = result;
  const tone = upside === null ? "neutral" : upside >= 0 ? "positive" : "negative";

  return (
    <div>
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-5">
        <Cell label="Current Price" value={formatPrice(currentPrice)} />
        <Cell label="Implied Price" value={formatPrice(impliedSharePrice)} emphasis />
        <Cell
          label={upside === null || upside >= 0 ? "Upside" : "Downside"}
          value={upside === null ? "—" : formatPercent(upside)}
          tone={tone}
          emphasis
        />
        <Cell label="Enterprise Value" value={formatCurrency(result.enterpriseValue)} />
        <Cell label="Equity Value" value={formatCurrency(result.equityValue)} />
      </div>

      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[11.5px] text-ink-faint">
        <span>PV of forecast {formatCurrency(result.pvOfForecast)}</span>
        <span>PV of terminal value {formatCurrency(result.pvOfTerminalValue)}</span>
        <span>Terminal value {formatPercent(result.terminalValueShare, 0)} of EV</span>
        <span>
          Net {result.netDebt < 0 ? "cash" : "debt"} {formatCurrency(Math.abs(result.netDebt))}
        </span>
        {result.minorityInterest !== 0 && (
          <span>Less NCI {formatCurrency(result.minorityInterest)}</span>
        )}
        <span>Diluted shares {formatCurrency(result.dilutedShares).replace("$", "")}</span>
      </div>
    </div>
  );
}

function Cell({
  label,
  value,
  tone = "neutral",
  emphasis,
}: {
  label: string;
  value: string;
  tone?: "positive" | "negative" | "neutral";
  emphasis?: boolean;
}) {
  const color =
    tone === "positive" ? "text-positive" : tone === "negative" ? "text-negative" : "text-ink";
  return (
    <div className="bg-raised px-4 py-3">
      <div className="text-[11px] uppercase tracking-wide text-ink-faint">{label}</div>
      <div className={`tabular mt-1 font-semibold ${emphasis ? "text-[22px]" : "text-[19px]"} ${color}`}>
        {value}
      </div>
    </div>
  );
}
