import Link from "next/link";
import { StaticChart } from "@/components/charts/StaticChart";
import { PresentationPrintButton } from "@/components/presentation/PresentationActions";
import { ProvenanceScope, rowAttrs, tableAttrs } from "@/components/provenance/ProvenanceTable";
import {
  formatDate,
  formatPercent,
  formatPrice,
  formatResearchValue,
} from "@/lib/format";
import type {
  PresentationSlideViewModel,
  PresentationTable,
  PresentationViewModel,
} from "@/lib/presentation";
import type { TearSheetValue } from "@/lib/tear-sheet";
import type {
  CompsMetricDefinition,
  CompsValueState,
} from "@/lib/comps/types";
import type {
  PresentationHistoricalModel,
  PresentationSensitivityMatrix,
  PresentationValuationRange,
} from "@/lib/presentation-valuation";

export function PresentationDocument({
  model,
  showActions = true,
  includeDisabled = false,
  scale = 0.85,
  selectedSlideId,
}: {
  model: PresentationViewModel;
  showActions?: boolean;
  includeDisabled?: boolean;
  scale?: number;
  selectedSlideId?: string;
}) {
  const slides = includeDisabled ? model.slides : model.enabledSlides;
  return (
    <div className="presentation-route">
      <ProvenanceScope ticker={model.ticker} />
      {showActions ? (
        <div className="presentation-actions app-chrome">
          <Link href={`/company/${model.ticker}`} className="presentation-secondary-action">View Company</Link>
          <Link href={`/company/${model.ticker}/presentation/edit`} className="presentation-secondary-action">Customize</Link>
          <PresentationPrintButton />
        </div>
      ) : null}
      <article className="presentation-deck" aria-label={`${model.companyName} equity research presentation`}>
        {slides.map((slide) => {
          const enabledIndex = model.enabledSlides.findIndex(({ id }) => id === slide.id);
          return (
            <div
              key={slide.id}
              id={`presentation-stage-${slide.id}`}
              className="presentation-slide-stage"
              data-selected={selectedSlideId === slide.id ? "true" : "false"}
              data-stage-enabled={slide.enabled ? "true" : "false"}
              style={{ "--presentation-scale": scale } as React.CSSProperties}
            >
              <PresentationSlide
                deck={model}
                slide={slide}
                number={enabledIndex >= 0 ? enabledIndex + 1 : null}
              />
            </div>
          );
        })}
      </article>
    </div>
  );
}

function PresentationSlide({
  deck,
  slide,
  number,
}: {
  deck: PresentationViewModel;
  slide: PresentationSlideViewModel;
  number: number | null;
}) {
  const titleId = `presentation-title-${slide.id}`;
  return (
    <section
      className={`presentation-slide presentation-slide-${slide.type}`}
      aria-labelledby={titleId}
      data-presentation-slide="true"
      data-slide-id={slide.id}
      data-slide-type={slide.type}
      data-enabled={slide.enabled ? "true" : "false"}
      data-slide-fit="fits"
    >
      {slide.type === "title" ? (
        <TitleSlide deck={deck} slide={slide} titleId={titleId} />
      ) : (
        <>
          <SlideHeader deck={deck} slide={slide} titleId={titleId} />
          <div className="presentation-slide-body" data-slide-fit-region="true">
            {renderSlide(deck, slide)}
          </div>
        </>
      )}
      <SlideFooter slide={slide} number={number} total={deck.enabledSlides.length} />
    </section>
  );
}

function TitleSlide({
  deck,
  slide,
  titleId,
}: {
  deck: PresentationViewModel;
  slide: PresentationSlideViewModel;
  titleId: string;
}) {
  return (
    <div className="presentation-title-body" data-slide-fit-region="true">
      <p className="presentation-title-kicker">{deck.config.title}</p>
      <h1 id={titleId}>{deck.companyName}</h1>
      <div className="presentation-title-rule" />
      <p className="presentation-title-subtitle">{deck.config.subtitle || slide.title}</p>
      <dl className="presentation-title-meta">
        <div><dt>Ticker</dt><dd>{deck.ticker}</dd></div>
        {deck.exchange ? <div><dt>Exchange</dt><dd>{deck.exchange}</dd></div> : null}
        {deck.industry ? <div><dt>Industry</dt><dd>{deck.industry}</dd></div> : null}
        {deck.marketAsOf ? <div><dt>Market Data</dt><dd>{formatDate(deck.marketAsOf)}</dd></div> : null}
      </dl>
    </div>
  );
}

function SlideHeader({
  deck,
  slide,
  titleId,
}: {
  deck: PresentationViewModel;
  slide: PresentationSlideViewModel;
  titleId: string;
}) {
  return (
    <header className="presentation-slide-header" data-slide-fit-region="true">
      <div>
        <p>{deck.companyName} <span>{deck.ticker}</span></p>
        <h2 id={titleId}>{slide.title}</h2>
      </div>
      <p className="presentation-slide-period">{presentationPeriodLabel(slide)}</p>
    </header>
  );
}

function presentationPeriodLabel(slide: PresentationSlideViewModel): string {
  if (slide.type === "historicalValuation") return `${slide.historicalValuation?.period ?? "5Y"} history`;
  if (slide.type === "comparableCompanies") return `${slide.comps?.totalPeerCount ?? 0} selected peers`;
  if (slide.type === "dcfSensitivity") {
    const matrix = slide.sensitivity;
    return matrix ? `${matrix.scenarioId} case · 5×5` : "DCF sensitivity";
  }
  return "historicalPeriod" in slide.config ? `${slide.period.actual} fiscal years` : "Current valuation";
}

function renderSlide(deck: PresentationViewModel, slide: PresentationSlideViewModel): React.ReactNode {
  switch (slide.type) {
    case "companyOverview": return <CompanyOverviewSlide deck={deck} slide={slide} />;
    case "financialPerformance": return <FinancialPerformanceSlide slide={slide} />;
    case "profitability": return <ProfitabilitySlide slide={slide} />;
    case "freeCashFlow": return <FreeCashFlowSlide slide={slide} />;
    case "capitalAllocation": return <CapitalAllocationSlide slide={slide} />;
    case "shareCount": return <ShareCountSlide slide={slide} />;
    case "valuationSummary": return <ValuationSummarySlide slide={slide} />;
    case "comparableCompanies": return <ComparableCompaniesSlide slide={slide} />;
    case "historicalValuation": return <HistoricalValuationSlide slide={slide} />;
    case "valuation": return <ValuationSlide slide={slide} />;
    case "dcfSensitivity": return <DcfSensitivitySlide slide={slide} />;
    case "title": return null;
  }
}

function CompanyOverviewSlide({ deck, slide }: { deck: PresentationViewModel; slide: PresentationSlideViewModel }) {
  return (
    <div className="presentation-overview-layout">
      <div className="presentation-overview-summary">
        <MetricGrid values={slide.metrics} />
        <section className="presentation-profile-block" aria-label="Company profile">
          <h3>Company Profile</h3>
          <dl>{slide.profile.slice(0, 6).map((item) => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl>
        </section>
        <p className="presentation-overview-note">
          {deck.industry ?? "Issuer metadata from SEC filings"}. Financial values use the latest canonical fiscal period.
        </p>
      </div>
      <ChartPanel charts={slide.charts} height={360} />
    </div>
  );
}

function FinancialPerformanceSlide({ slide }: { slide: PresentationSlideViewModel }) {
  return (
    <div className="presentation-split-layout presentation-split-table">
      <FinancialTable table={slide.table} />
      <ChartPanel charts={slide.charts} height={390} />
    </div>
  );
}

function ProfitabilitySlide({ slide }: { slide: PresentationSlideViewModel }) {
  return (
    <div className="presentation-split-layout">
      <ChartPanel charts={slide.charts} height={420} />
      <div className="presentation-metric-column">
        <MetricGrid values={slide.metrics} />
        <SlideNotes warnings={slide.warnings} />
      </div>
    </div>
  );
}

function FreeCashFlowSlide({ slide }: { slide: PresentationSlideViewModel }) {
  return (
    <div className="presentation-split-layout presentation-split-table">
      <FinancialTable table={slide.table} />
      <div>
        <ChartPanel charts={slide.charts} height={360} />
        <p className="presentation-method-note">Free cash flow is shown only when both operating cash flow and capital expenditures are available.</p>
      </div>
    </div>
  );
}

function CapitalAllocationSlide({ slide }: { slide: PresentationSlideViewModel }) {
  return (
    <div className="presentation-split-layout presentation-split-table">
      <ChartPanel charts={slide.charts} height={400} />
      <FinancialTable table={slide.table} />
    </div>
  );
}

function ShareCountSlide({ slide }: { slide: PresentationSlideViewModel }) {
  return (
    <div className="presentation-split-layout">
      <ChartPanel charts={slide.charts} height={405} />
      <div className="presentation-metric-column">
        <MetricGrid values={slide.metrics} />
        <FinancialTable table={slide.table} compact />
        <p className="presentation-method-note">
          {slide.shareCounts.basis === "asReported"
            ? "As-filed weighted averages may not be comparable across stock splits."
            : "Historical diluted weighted averages are restated when reported split history is available."}
        </p>
      </div>
    </div>
  );
}

function ValuationSlide({ slide }: { slide: PresentationSlideViewModel }) {
  return (
    <div className="presentation-valuation-layout">
      <MetricStrip values={slide.metrics} />
      <section className="presentation-dcf-panel" aria-label="Discounted cash flow valuation">
        <h3>Illustrative DCF</h3>
        {slide.dcf ? (
          <>
            <dl className="presentation-dcf-scenarios" style={{ gridTemplateColumns: `repeat(${slide.dcf.scenarios.length}, minmax(0, 1fr))` }}>
              {slide.dcf.scenarios.map((scenario) => (
                <div key={scenario.id} data-scenario={scenario.id}>
                  <dt>{scenario.label}</dt><dd>{formatPrice(scenario.impliedSharePrice)}</dd>
                  <span>{formatPercent(scenario.upside)} vs current price</span>
                </div>
              ))}
            </dl>
            <div className="presentation-dcf-method">
              <span>{formatPercent(slide.dcf.wacc)} WACC</span>
              <span>{formatPercent(slide.dcf.terminalGrowth)} terminal growth</span>
              <span>{formatPercent(slide.dcf.terminalValueShare)} terminal value share</span>
            </div>
          </>
        ) : (
          <div className="presentation-unavailable"><strong>DCF intentionally unavailable</strong><p>{slide.dcfStatus}</p></div>
        )}
      </section>
      <SlideNotes warnings={slide.warnings} />
    </div>
  );
}

function ComparableCompaniesSlide({ slide }: { slide: PresentationSlideViewModel }) {
  const model = slide.comps;
  if (!model?.available) {
    return <div className="presentation-unavailable"><strong>Comparable Companies unavailable</strong><p>Select peers on the Comps page, then return to the Presentation Builder.</p></div>;
  }
  const companies = [model.target, ...model.peers];
  return (
    <div className="presentation-comps-layout">
      <div className="presentation-comps-table-wrap">
        <table aria-label={`${model.target.ticker} comparable companies`}>
          <thead>
            <tr>
              <th scope="col">Company</th>
              {model.metrics.map((metric) => <th key={metric.id} scope="col">{metric.shortLabel}</th>)}
            </tr>
          </thead>
          <tbody>
            {companies.map((company, index) => (
              <tr key={company.ticker} data-target={index === 0 ? "true" : "false"}>
                <th scope="row"><strong>{company.ticker}</strong><span>{index === 0 ? "Target" : company.companyName}</span></th>
                {model.metrics.map((metric) => (
                  <td key={metric.id} className="tabular">{formatCompsValue(company.values[metric.id], metric)}</td>
                ))}
              </tr>
            ))}
            {model.statistics.map((row) => (
              <tr key={row.id} className="presentation-comps-stat-row" data-statistic={row.id}>
                <th scope="row">{row.label}</th>
                {model.metrics.map((metric) => (
                  <td key={metric.id} className="tabular">{formatCompsValue(row.values[metric.id], metric)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {model.impliedRange ? (
        <div className="presentation-comps-conclusion">
          <div><span>Method</span><strong>{model.impliedRange.metricLabel}</strong></div>
          <div><span>Peer Range</span><strong>{formatPrice(model.impliedRange.low)} – {formatPrice(model.impliedRange.high)}</strong></div>
          <div><span>Median Implied</span><strong>{formatPrice(model.impliedRange.central)}</strong></div>
          <div><span>Median vs Current</span><strong>{formatPercent(model.impliedRange.upside)}</strong></div>
        </div>
      ) : null}
      <SlideNotes warnings={slide.warnings} />
    </div>
  );
}

function formatCompsValue(state: CompsValueState | undefined, metric: CompsMetricDefinition): string {
  if (!state) return "—";
  if (state.status === "missing") return "—";
  if (state.status === "notMeaningful") return "NM";
  if (state.status === "notApplicable") return "N/A";
  const format = {
    price: "perShare",
    currency: "currency",
    shares: "shares",
    percent: "percent",
    multiple: "multiple",
  } as const;
  return formatResearchValue(state.value, format[metric.format]);
}

function HistoricalValuationSlide({ slide }: { slide: PresentationSlideViewModel }) {
  const model = slide.historicalValuation;
  if (!model?.available || !model.statistics) {
    return <div className="presentation-unavailable"><strong>Historical valuation unavailable</strong><p>Insufficient valid point-in-time valuation history is available for this issuer.</p></div>;
  }
  const stats = model.statistics;
  return (
    <div className="presentation-historical-layout">
      <figure className="presentation-historical-chart">
        <figcaption>{model.label} · {model.period}</figcaption>
        <StaticChart
          categories={model.categories.map((date) => date.slice(0, 7))}
          series={[{
            name: model.label,
            values: model.values,
            unit: model.format === "percent" ? "percent" : "ratio",
          }]}
          kind="line"
          height={390}
          renderer="svg"
          labelEndpoints
          ariaLabel={`${slide.title}: ${model.label} historical series`}
        />
      </figure>
      <div className="presentation-historical-summary">
        <p className="presentation-valuation-position">{model.positionLabel}</p>
        <dl>
          <HistoricalStat label="Current" value={stateNumber(stats.current)} model={model} />
          <HistoricalStat label="Median" value={stats.median} model={model} />
          <HistoricalStat label="25th / 75th" value={stats.percentile25} second={stats.percentile75} model={model} />
          <HistoricalStat label="Low / High" value={stats.low} second={stats.high} model={model} />
          <div><dt>Current Percentile</dt><dd>{stats.currentPercentile === null ? "—" : `${Math.round(stats.currentPercentile)}th`}</dd></div>
          <div><dt>Premium / (Discount)</dt><dd>{formatPercent(stats.premiumDiscount)}</dd></div>
        </dl>
        <p className="presentation-method-note">{stats.observationCount} valid month-end observations. Financial denominators use only filings available on each market date.</p>
        <SlideNotes warnings={slide.warnings} />
      </div>
    </div>
  );
}

function stateNumber(state: CompsValueState): number | null {
  return state.status === "valid" ? state.value : null;
}

function HistoricalStat({
  label,
  value,
  second,
  model,
}: {
  label: string;
  value: number | null;
  second?: number | null;
  model: PresentationHistoricalModel;
}) {
  const rendered = formatResearchValue(value, model.format);
  return <div><dt>{label}</dt><dd>{second === undefined ? rendered : `${rendered} / ${formatResearchValue(second, model.format)}`}</dd></div>;
}

function DcfSensitivitySlide({ slide }: { slide: PresentationSlideViewModel }) {
  const matrix = slide.sensitivity;
  if (!matrix?.available) {
    return <div className="presentation-unavailable"><strong>DCF sensitivity unavailable</strong><p>{matrix?.reason ?? slide.dcfStatus}</p></div>;
  }
  const terminalLabel = matrix.terminalMethod === "perpetuityGrowth" ? "Terminal Growth" : "Exit EV / EBITDA";
  return (
    <div className="presentation-sensitivity-layout">
      <div className="presentation-sensitivity-heading">
        <div><span>Scenario</span><strong>{matrix.scenarioId}</strong></div>
        <div><span>Method</span><strong>{terminalLabel}</strong></div>
        <div><span>Center Value</span><strong>{formatPrice(matrix.centerPrice)}</strong></div>
      </div>
      <div className="presentation-sensitivity-table-wrap">
        <table aria-label={`${matrix.scenarioId} DCF sensitivity: WACC by ${terminalLabel}`}>
          <thead><tr><th scope="col">WACC \ {terminalLabel}</th>{matrix.columnLabels.map((value) => <th key={value} scope="col">{formatTerminalAssumption(value, matrix)}</th>)}</tr></thead>
          <tbody>{matrix.rows.map((row, rowIndex) => (
            <tr key={matrix.rowLabels[rowIndex]}>
              <th scope="row">{formatPercent(matrix.rowLabels[rowIndex])}</th>
              {row.map((cell, columnIndex) => (
                <td key={`${rowIndex}-${columnIndex}`} data-center={cell.isCenter ? "true" : "false"} data-state={cell.state} className="tabular">
                  {formatSensitivityCell(cell.state, cell.value)}
                </td>
              ))}
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p className="presentation-method-note">Each cell is a canonical DCF evaluation. The highlighted intersection is the selected scenario&apos;s unchanged base assumption pair.</p>
      <SlideNotes warnings={slide.warnings} />
    </div>
  );
}

function formatTerminalAssumption(value: number, matrix: PresentationSensitivityMatrix): string {
  return matrix.terminalMethod === "perpetuityGrowth"
    ? formatPercent(value)
    : formatResearchValue(value, "multiple");
}

function formatSensitivityCell(state: PresentationSensitivityMatrix["rows"][number][number]["state"], value: number | null): string {
  if (state === "invalid") return "Invalid";
  if (state === "notMeaningful") return "NM";
  if (state === "notApplicable") return "N/A";
  return state === "valid" ? formatPrice(value) : "—";
}

function ValuationSummarySlide({ slide }: { slide: PresentationSlideViewModel }) {
  const summary = slide.valuationSummary;
  if (!summary || (!summary.ranges.length && !summary.historical)) {
    return <div className="presentation-unavailable"><strong>Valuation summary unavailable</strong><p>No selected methodology has sufficient canonical output.</p></div>;
  }
  return (
    <div className="presentation-valuation-summary-layout">
      {summary.ranges.length ? (
        <section className="presentation-football-field" aria-label="Implied valuation ranges">
          <div className="presentation-football-scale">
            <span>{formatPrice(summary.scaleLow)}</span>
            <strong>Implied Share Price</strong>
            <span>{formatPrice(summary.scaleHigh)}</span>
          </div>
          <div className="presentation-football-plot">
            {summary.currentPricePosition !== null ? (
              <div className="presentation-current-price-marker" style={{ "--current-position": `${summary.currentPricePosition}%` } as React.CSSProperties}>
                <span>Current {formatPrice(summary.currentPrice)}</span>
              </div>
            ) : null}
            {summary.ranges.map((range) => <ValuationRangeRow key={range.id} range={range} />)}
          </div>
        </section>
      ) : null}
      {summary.historical ? (
        <section className="presentation-summary-history" aria-label="Historical valuation context">
          <div>
            <span>Historical Context</span>
            <strong>{summary.historical.label}</strong>
            <p>{summary.historical.positionLabel}</p>
          </div>
          <dl>
            <HistoricalStat label="Current" value={summary.historical.statistics ? stateNumber(summary.historical.statistics.current) : null} model={summary.historical} />
            <HistoricalStat label="Median" value={summary.historical.statistics?.median ?? null} model={summary.historical} />
            <div><dt>Percentile</dt><dd>{summary.historical.statistics?.currentPercentile === null || summary.historical.statistics?.currentPercentile === undefined ? "—" : `${Math.round(summary.historical.statistics.currentPercentile)}th`}</dd></div>
          </dl>
        </section>
      ) : null}
      <SlideNotes warnings={slide.warnings} />
    </div>
  );
}

function ValuationRangeRow({ range }: { range: PresentationValuationRange }) {
  const style = {
    "--range-low": `${range.lowPosition}%`,
    "--range-center": `${range.centralPosition}%`,
    "--range-high": `${range.highPosition}%`,
  } as React.CSSProperties;
  return (
    <div className="presentation-football-row" style={style}>
      <div><strong>{range.label}</strong><span>{formatPrice(range.low)} – {formatPrice(range.high)}</span></div>
      <div className="presentation-football-track"><span className="presentation-football-range" /><span className="presentation-football-center" aria-label={`${range.label} central value ${formatPrice(range.central)}`} /></div>
      <strong>{formatPrice(range.central)}</strong>
    </div>
  );
}

function ChartPanel({ charts, height }: { charts: PresentationSlideViewModel["charts"]; height: number }) {
  if (!charts.length) return <div className="presentation-unavailable"><strong>Chart unavailable</strong><p>The selected series does not have sufficient reliable history.</p></div>;
  return (
    <div className="presentation-chart-panel" data-chart-count={charts.length}>
      {charts.map((chart) => (
        <figure key={chart.id}>
          <figcaption>{chart.title}</figcaption>
          <StaticChart
            categories={chart.categories}
            series={chart.series}
            kind={chart.kind}
            height={charts.length > 1 ? Math.floor(height / charts.length) : height}
            renderer="svg"
            ariaLabel={chart.ariaLabel}
          />
        </figure>
      ))}
    </div>
  );
}

function MetricStrip({ values }: { values: TearSheetValue[] }) {
  if (!values.length) return <div className="presentation-unavailable"><strong>Metrics unavailable</strong><p>No selected valuation metrics are supported for this issuer.</p></div>;
  return <dl className="presentation-metric-strip">{values.map((item) => <div key={item.label}><dt>{item.label}</dt><dd>{formatResearchValue(item.value, item.format)}</dd></div>)}</dl>;
}

function MetricGrid({ values }: { values: TearSheetValue[] }) {
  if (!values.length) return <div className="presentation-unavailable"><strong>Metrics unavailable</strong><p>No selected metrics are supported for this issuer.</p></div>;
  return <dl className="presentation-metric-grid">{values.map((item) => <div key={item.label}><dt>{item.label}</dt><dd>{formatResearchValue(item.value, item.format)}</dd></div>)}</dl>;
}

function FinancialTable({ table, compact = false }: { table: PresentationTable | null; compact?: boolean }) {
  if (!table?.rows.length) return <div className="presentation-unavailable"><strong>History unavailable</strong><p>No selected historical rows are supported for this issuer.</p></div>;
  return (
    <div className={`presentation-table-wrap${compact ? " presentation-table-compact" : ""}`}>
      <table {...tableAttrs("item", table.periodKeys)}>
        <thead><tr><th scope="col">USD except per-share data</th>{table.periodLabels.map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{table.rows.map((row) => (
          <tr key={row.key} {...(row.sourceKind ? rowAttrs(row.key, row.sourceKind) : {})}>
            <th scope="row">{row.label}</th>
            {row.values.map((value, index) => <td key={`${row.key}-${table.periodKeys[index]}`} className="pv-cell tabular">{formatResearchValue(value, row.format)}</td>)}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function SlideNotes({ warnings }: { warnings: string[] }) {
  if (!warnings.length) return null;
  return <div className="presentation-slide-notes"><h3>Issuer Notes</h3>{warnings.slice(0, 3).map((warning) => <p key={warning}>{warning}</p>)}</div>;
}

function SlideFooter({ slide, number, total }: { slide: PresentationSlideViewModel; number: number | null; total: number }) {
  return (
    <footer className="presentation-slide-footer" data-slide-fit-region="true">
      <div>{slide.sourceDisclosure.map((line) => <p key={line}>{line}</p>)}</div>
      <span>{number === null ? "Excluded" : `${number} / ${total}`}</span>
    </footer>
  );
}
