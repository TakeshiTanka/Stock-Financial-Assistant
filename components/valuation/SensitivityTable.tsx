"use client";

import { useState } from "react";
import { Segmented } from "@/components/ui/Controls";
import { formatCompact, formatPercent, formatPrice } from "@/lib/format";
import type {
  DcfSensitivityMatrix,
  SensitivityCell,
  SensitivityMatrix,
} from "@/lib/valuation/sensitivity";

type DisplayMode = "price" | "upside";

export function SensitivityTable({
  matrix,
  scenarioLabel,
}: {
  matrix: DcfSensitivityMatrix;
  scenarioLabel: string;
}) {
  if (!matrix.available) {
    return (
      <section className="dcf-sensitivity" aria-labelledby="dcf-sensitivity-heading">
        <div className="dcf-sensitivity-heading">
          <div>
            <h2 id="dcf-sensitivity-heading">DCF Sensitivity</h2>
            <p>{scenarioLabel} operating assumptions</p>
          </div>
          <span data-state={matrix.state}>Unavailable</span>
        </div>
        <p className="dcf-sensitivity-unavailable">{matrix.reason}</p>
      </section>
    );
  }

  return <AvailableSensitivity matrix={matrix} scenarioLabel={scenarioLabel} />;
}

function AvailableSensitivity({ matrix, scenarioLabel }: { matrix: SensitivityMatrix; scenarioLabel: string }) {
  const [display, setDisplay] = useState<DisplayMode>("price");
  const [selectedCoordinates, setSelectedCoordinates] = useState<[number, number]>([
    matrix.wacc.centerIndex,
    matrix.terminal.centerIndex,
  ]);
  const selected = matrix.rows[selectedCoordinates[0]]?.[selectedCoordinates[1]] ?? matrix.center;
  const terminalLabel = matrix.terminalMethod === "perpetuityGrowth" ? "Terminal Growth" : "Exit EV/EBITDA";

  return (
    <section className="dcf-sensitivity" aria-labelledby="dcf-sensitivity-heading">
      <div className="dcf-sensitivity-heading">
        <div>
          <h2 id="dcf-sensitivity-heading">DCF Sensitivity</h2>
          <p>{scenarioLabel} operating assumptions · {matrix.size}×{matrix.size} canonical DCF evaluations</p>
        </div>
        <Segmented
          label="Sensitivity display"
          value={display}
          options={[{ id: "price", label: "Share Price" }, { id: "upside", label: "Upside / Downside" }]}
          onChange={(value) => setDisplay(value as DisplayMode)}
        />
      </div>

      <div className="dcf-sensitivity-layout">
        <div className="dcf-sensitivity-table-wrap" tabIndex={0} role="region" aria-label="Scrollable DCF sensitivity matrix">
          <table>
            <caption>{scenarioLabel} implied share price sensitivity by WACC and {terminalLabel.toLowerCase()}</caption>
            <thead>
              <tr>
                <th scope="col" rowSpan={2}>WACC</th>
                <th scope="colgroup" colSpan={matrix.terminal.values.length}>{terminalLabel}</th>
              </tr>
              <tr>
                {matrix.terminal.values.map((value, index) => (
                  <th scope="col" key={value} data-anchor={index === matrix.terminal.centerIndex ? "true" : undefined}>
                    {formatTerminal(value, matrix)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matrix.rows.map((row, rowIndex) => (
                <tr key={matrix.wacc.values[rowIndex]}>
                  <th scope="row" data-anchor={rowIndex === matrix.wacc.centerIndex ? "true" : undefined}>
                    {formatPercent(matrix.wacc.values[rowIndex], 2)}
                  </th>
                  {row.map((cell) => (
                    <SensitivityCellButton
                      key={`${cell.rowIndex}-${cell.columnIndex}`}
                      cell={cell}
                      display={display}
                      terminalLabel={terminalLabel}
                      selected={cell.rowIndex === selected.rowIndex && cell.columnIndex === selected.columnIndex}
                      onSelect={() => setSelectedCoordinates([cell.rowIndex, cell.columnIndex])}
                    />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <SelectedCellDetail cell={selected} terminalLabel={terminalLabel} scenarioLabel={scenarioLabel} />
      </div>

      {matrix.range ? (
        <dl className="dcf-sensitivity-range" aria-label="Sensitivity range across valid cells">
          <div><dt>Low</dt><dd>{formatPrice(matrix.range.low)}</dd></div>
          <div><dt>Median</dt><dd>{formatPrice(matrix.range.median)}</dd></div>
          <div><dt>High</dt><dd>{formatPrice(matrix.range.high)}</dd></div>
          <div><dt>Valid Cells</dt><dd>{matrix.range.validCells}/{matrix.size * matrix.size}</dd></div>
        </dl>
      ) : null}

      <details className="dcf-sensitivity-methodology">
        <summary>Methodology and source basis</summary>
        <p>{matrix.methodology}</p>
        <p>
          Enterprise value equals present value of forecast UFCF plus present value of terminal value.
          Canonical net debt and noncontrolling interests are then subtracted before dividing by diluted shares.
          Sensitivity values are calculated analysis, not SEC-reported facts or investment recommendations.
        </p>
      </details>
    </section>
  );
}

function SensitivityCellButton({
  cell,
  display,
  terminalLabel,
  selected,
  onSelect,
}: {
  cell: SensitivityCell;
  display: DisplayMode;
  terminalLabel: string;
  selected: boolean;
  onSelect: () => void;
}) {
  if (cell.state !== "valid" || !cell.detail) {
    return (
      <td data-state={cell.state} title={cell.reason ?? undefined} aria-label={`${stateLabel(cell.state)}. ${cell.reason ?? ""}`}>
        {stateLabel(cell.state)}
      </td>
    );
  }

  const value = display === "price"
    ? formatPrice(cell.detail.impliedSharePrice)
    : formatPercent(cell.detail.upside);
  const anchor = cell.isCenter ? " Anchor cell." : "";
  return (
    <td data-state="valid" data-tone={toneFor(cell)} data-center={cell.isCenter ? "true" : undefined}>
      <button
        type="button"
        aria-pressed={selected}
        aria-label={`${value}. WACC ${formatPercent(cell.wacc, 2)}. ${terminalLabel} ${formatTerminalValue(cell.terminalAssumption, terminalLabel)}.${anchor}`}
        onClick={onSelect}
      >
        {value}
      </button>
    </td>
  );
}

function SelectedCellDetail({
  cell,
  terminalLabel,
  scenarioLabel,
}: {
  cell: SensitivityCell;
  terminalLabel: string;
  scenarioLabel: string;
}) {
  if (cell.state !== "valid" || !cell.detail) {
    return (
      <aside className="dcf-sensitivity-detail" aria-live="polite">
        <h3>Selected Cell</h3>
        <strong>{stateLabel(cell.state)}</strong>
        <p>{cell.reason}</p>
      </aside>
    );
  }

  const { detail } = cell;
  const rows: Array<[string, string]> = [
    ["Scenario", scenarioLabel],
    ["WACC", formatPercent(cell.wacc, 2)],
    [terminalLabel, formatTerminalValue(cell.terminalAssumption, terminalLabel)],
    ["PV Forecast UFCF", formatCompact(detail.pvOfForecast)],
    ["Terminal Value", formatCompact(detail.terminalValue)],
    ["PV Terminal Value", formatCompact(detail.pvOfTerminalValue)],
    ["Enterprise Value", formatCompact(detail.enterpriseValue)],
    ["Net Debt / (Net Cash)", formatCompact(detail.netDebt)],
    ["Noncontrolling Interests", formatCompact(detail.minorityInterest)],
    ["Equity Value", formatCompact(detail.equityValue)],
    ["Diluted Shares", formatCompact(detail.dilutedShares)],
    ["Implied Share Price", formatPrice(detail.impliedSharePrice)],
    ["Upside / Downside", formatPercent(detail.upside)],
    ["Terminal Value / EV", formatPercent(detail.terminalValueShare)],
  ];

  return (
    <aside className="dcf-sensitivity-detail" aria-live="polite">
      <h3>Selected Cell{cell.isCenter ? " · Anchor" : ""}</h3>
      <dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <p>{detail.terminalBasis}</p>
    </aside>
  );
}

function formatTerminal(value: number, matrix: SensitivityMatrix): string {
  return matrix.terminalMethod === "perpetuityGrowth" ? formatPercent(value, 2) : `${value.toFixed(1)}×`;
}

function formatTerminalValue(value: number, label: string): string {
  return label === "Terminal Growth" ? formatPercent(value, 2) : `${value.toFixed(1)}×`;
}

function stateLabel(state: SensitivityCell["state"]): string {
  if (state === "invalid") return "Invalid";
  if (state === "notMeaningful") return "NM";
  if (state === "notApplicable") return "N/A";
  if (state === "missing") return "Missing";
  return "Available";
}

function toneFor(cell: SensitivityCell): "positive" | "negative" | "neutral" {
  const upside = cell.detail?.upside;
  if (upside === null || upside === undefined) return "neutral";
  if (upside > 0.001) return "positive";
  if (upside < -0.001) return "negative";
  return "neutral";
}
