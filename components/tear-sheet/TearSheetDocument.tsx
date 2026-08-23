import Link from "next/link";
import { StaticChart } from "@/components/charts/StaticChart";
import { ProvenanceScope, rowAttrs, tableAttrs } from "@/components/provenance/ProvenanceTable";
import { TearSheetPrintButton } from "@/components/tear-sheet/TearSheetActions";
import {
  formatPercent,
  formatPrice,
  formatResearchValue,
} from "@/lib/format";
import type { TearSheetValue, TearSheetViewModel } from "@/lib/tear-sheet";
import type { TearSheetSectionId } from "@/lib/tear-sheet-config";

export function TearSheetDocument({
  model,
  showActions = true,
}: {
  model: TearSheetViewModel;
  showActions?: boolean;
}) {
  const enabled = new Set(model.enabledSections);

  return (
    <div className="tear-sheet-route">
      <ProvenanceScope ticker={model.ticker} />
      {showActions ? (
        <div className="tear-sheet-actions mx-auto mb-3 flex max-w-[8.5in] items-center justify-end gap-2">
          <Link href={`/company/${model.ticker}`} className="tear-sheet-action-secondary">
            View Company
          </Link>
          <Link href={`/company/${model.ticker}/tear-sheet/edit`} className="tear-sheet-action-secondary">
            Customize
          </Link>
          <a href="#tear-sheet-sources" className="tear-sheet-action-secondary">
            View Sources
          </a>
          <TearSheetPrintButton />
        </div>
      ) : null}

      <article
        className={`tear-sheet-paper tear-sheet-density-${model.config.density} mx-auto max-w-[8.5in] border border-border bg-raised`}
        aria-labelledby="tear-sheet-title"
        data-print-document="tear-sheet"
        data-density={model.config.density}
      >
        <TearSheetHeader model={model} />

        <div className="tear-sheet-section-grid">
          {model.sectionOrder.map((id) => {
            if (!enabled.has(id)) return null;
            const section = renderSection(id, model);
            return section ? (
              <div key={id} className={`tear-sheet-block tear-sheet-block-${id}`} data-tear-section={id}>
                {section}
              </div>
            ) : null;
          })}
        </div>

        <footer id="tear-sheet-sources" className="tear-sheet-sources" data-page-fit-end="true">
          <h2>Sources &amp; Methodology</h2>
          {model.sourceDisclosure.map((line) => <p key={line}>{line}</p>)}
        </footer>
      </article>
    </div>
  );
}

function TearSheetHeader({ model }: { model: TearSheetViewModel }) {
  return (
    <header className="tear-sheet-header">
      <div className="flex min-w-0 items-start justify-between gap-5">
        <div className="min-w-0">
          <p className="tear-sheet-kicker">Equity Research Tear Sheet</p>
          <h1 id="tear-sheet-title" className="tear-sheet-company-name">{model.companyName}</h1>
          <p className="tear-sheet-company-meta">
            {[model.industry, model.exchange, model.fiscalYearEnd ? `FY end ${model.fiscalYearEnd}` : null]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <div className="tear-sheet-ticker" aria-label={`Ticker ${model.ticker}`}>{model.ticker}</div>
      </div>
      {model.config.marketSnapshot ? (
        <dl className="tear-sheet-market-grid">
          {model.market.map((item) => (
            <div key={item.label}>
              <dt>{item.label}</dt>
              <dd
                className={
                  item.label === "1Y Performance" && item.value !== null
                    ? item.value >= 0 ? "text-positive" : "text-negative"
                    : undefined
                }
              >
                {formatResearchValue(item.value, item.format)}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </header>
  );
}

function renderSection(id: TearSheetSectionId, model: TearSheetViewModel): React.ReactNode {
  switch (id) {
    case "companyProfile": return <CompanyProfileSection model={model} />;
    case "financialSummary": return <FinancialSummarySection model={model} />;
    case "keyMetrics": return <KeyMetricsSection model={model} />;
    case "historicalCharts": return <HistoricalChartsSection model={model} />;
    case "capitalAllocation": return <CapitalAllocationSection model={model} />;
    case "dcfValuation": return <DcfSection model={model} />;
    case "shareCount": return <ShareCountSection model={model} />;
    case "researchSignals": return <ResearchSignalsSection model={model} />;
  }
}

function CompanyProfileSection({ model }: { model: TearSheetViewModel }) {
  if (!model.profile.length) return null;
  return (
    <section className="tear-sheet-profile" aria-labelledby="tear-profile-heading">
      <DocumentHeading id="tear-profile-heading">Business Profile</DocumentHeading>
      <dl>
        {model.profile.map((item) => (
          <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>
        ))}
      </dl>
    </section>
  );
}

function FinancialSummarySection({ model }: { model: TearSheetViewModel }) {
  if (!model.financial.rows.length) return null;
  return (
    <section className="min-w-0" aria-labelledby="tear-financial-heading">
      <DocumentHeading id="tear-financial-heading" note={`${model.period.actual}-year canonical history`}>
        Financial Summary
      </DocumentHeading>
      <div className="tear-sheet-table-wrap">
        <table
          className="tear-sheet-financial-table"
          aria-describedby="tear-financial-note"
          {...tableAttrs("item", model.financial.periodKeys)}
        >
          <thead>
            <tr>
              <th scope="col">USD except per-share data</th>
              {model.financial.periodLabels.map((label) => <th key={label} scope="col">{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {model.financial.rows.map((row) => (
              <tr key={row.key} {...rowAttrs(row.key, row.sourceKind)}>
                <th scope="row">{row.label}</th>
                {row.values.map((value, index) => (
                  <td key={`${row.key}-${model.financial.periodKeys[index]}`} className="pv-cell tabular">
                    {formatResearchValue(value, row.format)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p id="tear-financial-note" className="tear-sheet-table-note">
        Select a value online to inspect its SEC fact or calculation lineage. Missing values are shown as dashes.
      </p>
    </section>
  );
}

function KeyMetricsSection({ model }: { model: TearSheetViewModel }) {
  if (!model.keyMetrics.length) return null;
  return (
    <aside className="min-w-0" aria-labelledby="tear-key-heading">
      <DocumentHeading id="tear-key-heading">Key Metrics</DocumentHeading>
      <div className="tear-sheet-key-groups">
        {model.keyMetrics.map((group) => (
          <section key={group.id} aria-label={group.title}>
            <h3>{group.title}</h3>
            <CompactValues values={group.values} />
            {group.note ? <p>{group.note}</p> : null}
          </section>
        ))}
      </div>
    </aside>
  );
}

function HistoricalChartsSection({ model }: { model: TearSheetViewModel }) {
  if (!model.charts.length) return null;
  const height = model.config.density === "standard" ? 190 : 166;
  return (
    <section className="tear-sheet-charts" aria-labelledby="tear-charts-heading">
      <DocumentHeading id="tear-charts-heading" note={`Latest ${model.period.actual} fiscal years`}>
        Historical Performance
      </DocumentHeading>
      <div className="tear-sheet-chart-grid" data-chart-count={model.charts.length}>
        {model.charts.map((chart) => (
          <figure key={chart.id}>
            <figcaption>{chart.title}</figcaption>
            <StaticChart
              categories={chart.categories}
              series={chart.series}
              kind={chart.kind}
              height={height}
              renderer="svg"
              ariaLabel={chart.ariaLabel}
            />
          </figure>
        ))}
      </div>
    </section>
  );
}

function ResearchSignalsSection({ model }: { model: TearSheetViewModel }) {
  if (!model.signals.length) return null;
  return (
    <section className="tear-sheet-signals" aria-labelledby="tear-signals-heading">
      <DocumentHeading id="tear-signals-heading">Research Signals</DocumentHeading>
      <div>
        {model.signals.map((signal) => (
          <article key={signal.id} data-direction={signal.direction}>
            <h3>{signal.title}</h3><p>{signal.detail}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

function DocumentHeading({ id, note, children }: { id: string; note?: string; children: React.ReactNode }) {
  return (
    <div className="tear-sheet-section-heading">
      <h2 id={id}>{children}</h2>
      {note ? <span>{note}</span> : null}
    </div>
  );
}

function CompactValues({ values }: { values: TearSheetValue[] }) {
  return (
    <dl className="tear-sheet-compact-values">
      {values.map((item) => (
        <div key={item.label}><dt>{item.label}</dt><dd>{formatResearchValue(item.value, item.format)}</dd></div>
      ))}
    </dl>
  );
}

function CapitalAllocationSection({ model }: { model: TearSheetViewModel }) {
  const year = model.capitalAllocation;
  if (!year) return null;
  const values = ([
    { label: "CapEx", value: year.uses.capex, format: "currency" },
    { label: "Buybacks", value: year.uses.buybacks, format: "currency" },
    { label: "Dividends", value: year.uses.dividends, format: "currency" },
    { label: "Acquisitions", value: year.uses.acquisitions, format: "currency" },
    { label: "CapEx / Revenue", value: year.capexToRevenue, format: "percent" },
    { label: "Buyback Yield", value: year.buybackYield, format: "percent" },
    { label: "Capital Return Yield", value: year.capitalReturnYield, format: "percent" },
  ] satisfies TearSheetValue[]).filter((item) => item.value !== null);
  if (!values.length) return null;
  return (
    <section aria-labelledby="tear-capital-heading">
      <DocumentHeading id="tear-capital-heading" note={`FY${year.fiscalYear}`}>Capital Allocation</DocumentHeading>
      <CompactValues values={values} />
    </section>
  );
}

function DcfSection({ model }: { model: TearSheetViewModel }) {
  return (
    <section aria-labelledby="tear-dcf-heading">
      <DocumentHeading id="tear-dcf-heading">DCF Valuation</DocumentHeading>
      {model.dcf ? (
        <>
          <dl className="tear-sheet-scenarios" style={{ gridTemplateColumns: `repeat(${model.dcf.scenarios.length}, minmax(0, 1fr))` }}>
            {model.dcf.scenarios.map((scenario) => (
              <div key={scenario.id} data-scenario={scenario.id}>
                <dt>{scenario.label}</dt><dd>{formatPrice(scenario.impliedSharePrice)}</dd>
              </div>
            ))}
          </dl>
          <dl className="tear-sheet-dcf-bridge">
            <div><dt>Current Price</dt><dd>{formatResearchValue(model.market[0]?.value ?? null, "perShare")}</dd></div>
            <div><dt>{model.dcfUpside.label}</dt><dd>{formatPercent(model.dcfUpside.value)}</dd></div>
          </dl>
          <p>{formatPercent(model.dcf.wacc)} WACC · {formatPercent(model.dcf.terminalGrowth)} terminal growth</p>
        </>
      ) : <p className="tear-sheet-unavailable">{model.dcfStatus}</p>}
    </section>
  );
}

function ShareCountSection({ model }: { model: TearSheetViewModel }) {
  const values = ([
    { label: "Diluted Weighted Average", value: model.shareCounts.latestDiluted, format: "shares" },
    ...model.shareCounts.changes.map((change) => ({ label: `${change.years}Y Change`, value: change.change, format: "percent" as const })),
  ] satisfies TearSheetValue[]).filter((item) => item.value !== null);
  if (!values.length) return null;
  const note = model.shareCounts.basis === "asReported"
    ? "As-filed diluted weighted averages; split-spanning periods may not be comparable."
    : model.shareCounts.splitsKnown
      ? model.shareCounts.splitAdjusted
        ? "Historical diluted weighted averages are restated for reported splits."
        : "No reported split affected the displayed history."
      : "Split history unavailable; comparability is not confirmed.";
  return (
    <section aria-labelledby="tear-shares-heading">
      <DocumentHeading id="tear-shares-heading">Share Count</DocumentHeading>
      <CompactValues values={values} />
      <p className="tear-sheet-share-note">{note}</p>
    </section>
  );
}
