import { DcfWorkbench } from "@/components/valuation/DcfWorkbench";
import { loadCompanyOrNotFound } from "@/lib/company-data";
import { buildAnchor, buildHistory, buildWaccInputs, deriveDefaults } from "@/lib/valuation/inputs";
import { computeWacc } from "@/lib/valuation/wacc";

export default async function ValuationPage({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = await params;
  const data = await loadCompanyOrNotFound(ticker);

  // Anchor, defaults and WACC inputs are all derived on the server from cached
  // filings, so the client receives plain numbers and performs no financial
  // derivation of its own.
  const anchor = buildAnchor(data);
  const history = buildHistory(data.financials, 5);
  const { assumptions: baseDrivers, fallbacks } = deriveDefaults(history);

  // Beta, the risk-free rate and the ERP have no wired source, so the build-up
  // starts incomplete by design. The panel shows exactly which inputs are
  // missing rather than producing a number from silent defaults.
  const waccInputs = buildWaccInputs(data);
  const waccOutcome = computeWacc(waccInputs);

  return (
    <div className="space-y-4">
      <p className="text-[12px] leading-relaxed text-ink-faint">
        Five-year unlevered discounted cash flow. Historical figures come from SEC filings as
        reported; forecast assumptions are seeded from three-year medians and are fully editable.
        Terminal value supports perpetuity growth or an exit multiple. Not investment advice.
      </p>

      <DcfWorkbench
        anchor={anchor}
        history={history}
        baseDrivers={baseDrivers}
        fallbacks={fallbacks}
        waccInputs={waccInputs}
        waccOutcome={waccOutcome}
      />
    </div>
  );
}
