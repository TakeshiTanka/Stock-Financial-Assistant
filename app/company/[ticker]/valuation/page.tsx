import { DcfWorkbench } from "@/components/valuation/DcfWorkbench";
import { loadCompanyOrNotFound } from "@/lib/company-data";
import { buildAnchor, buildHistory, deriveDefaults } from "@/lib/valuation/inputs";

export default async function ValuationPage({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = await params;
  const data = await loadCompanyOrNotFound(ticker);

  // Anchor and defaults are derived on the server from already-cached filings,
  // so the client receives plain numbers and does no financial derivation.
  const anchor = buildAnchor(data);
  const history = buildHistory(data.financials, 5);
  const { assumptions: baseDrivers, fallbacks } = deriveDefaults(history);

  return (
    <div className="space-y-4">
      <p className="text-[12px] leading-relaxed text-ink-faint">
        Five-year unlevered discounted cash flow. Historical figures come from SEC filings as
        reported; forecast assumptions are seeded from three-year medians and are fully editable.
        Terminal value uses Gordon Growth. Not investment advice.
      </p>

      <DcfWorkbench
        anchor={anchor}
        history={history}
        baseDrivers={baseDrivers}
        fallbacks={fallbacks}
      />
    </div>
  );
}
