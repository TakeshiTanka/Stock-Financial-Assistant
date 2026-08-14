"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { EChart, type ChartHandle } from "@/components/charts/EChart";
import {
  PALETTES,
  buildChartOption,
  unitFacets,
  valueFormatter,
  type ChartKind,
  type ChartSurface,
  type SeriesInput,
} from "@/lib/chart-theme";
import { CATALOG_GROUP_ORDER, type SeriesCatalog } from "@/lib/studio-data";

const ASPECTS = [
  { id: "16:9", label: "16:9 slide", width: 1280, height: 720 },
  { id: "4:3", label: "4:3 slide", width: 1120, height: 840 },
  { id: "wide", label: "Wide banner", width: 1600, height: 620 },
  { id: "square", label: "Square", width: 1000, height: 1000 },
];

const KINDS: Array<{ id: ChartKind; label: string }> = [
  { id: "bar", label: "Bar" },
  { id: "line", label: "Line" },
  { id: "area", label: "Area" },
];

const SURFACES: Array<{ id: ChartSurface; label: string }> = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "transparent", label: "Transparent" },
];

export function ChartStudio({
  catalog,
  ticker,
  companyName,
}: {
  catalog: SeriesCatalog;
  ticker: string;
  companyName: string;
}) {
  const [selected, setSelected] = useState<string[]>(() => {
    const revenue = catalog.entries.find((e) => e.key === "item:revenue");
    const income = catalog.entries.find((e) => e.key === "item:netIncome");
    return [revenue?.key, income?.key].filter(Boolean) as string[];
  });
  const [basis, setBasis] = useState<"annual" | "quarterly">("annual");
  const [count, setCount] = useState(10);
  const [kind, setKind] = useState<ChartKind>("bar");
  const [surface, setSurface] = useState<ChartSurface>("light");
  const [paletteId, setPaletteId] = useState(PALETTES[0].id);
  const [aspectId, setAspectId] = useState(ASPECTS[0].id);
  const [fontScale, setFontScale] = useState(1);
  const [labelEndpoints, setLabelEndpoints] = useState(true);
  const [title, setTitle] = useState(`${companyName} — Revenue & Net Income`);
  const [subtitle, setSubtitle] = useState("");
  const [showTable, setShowTable] = useState(false);
  const [filter, setFilter] = useState("");
  const [status, setStatus] = useState<string | null>(null);

  const chartRef = useRef<ChartHandle>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  const aspect = ASPECTS.find((a) => a.id === aspectId)!;
  const palette = PALETTES.find((p) => p.id === paletteId)!;

  const allPeriods = basis === "annual" ? catalog.annualPeriods : catalog.quarterlyPeriods;
  const periods = allPeriods.slice(-count);

  const series: SeriesInput[] = useMemo(
    () =>
      selected
        .map((key) => catalog.entries.find((e) => e.key === key))
        .filter((e): e is NonNullable<typeof e> => Boolean(e))
        .map((entry) => ({
          name: entry.label,
          values: (basis === "annual" ? entry.annual : entry.quarterly).slice(-count),
          unit: entry.unit,
        })),
    [selected, catalog.entries, basis, count],
  );

  const facetCount = unitFacets(series).length;

  const option = useMemo(
    () =>
      buildChartOption({
        categories: periods.map((p) => (basis === "annual" ? `FY${p}` : p)),
        series,
        kind,
        surface,
        palette,
        width: aspect.width,
        height: aspect.height,
        title: title.trim() || undefined,
        subtitle: subtitle.trim() || undefined,
        sourceNote: `Source: SEC EDGAR ${basis === "annual" ? "10-K" : "10-Q"} filings · ${ticker}`,
        labelEndpoints,
        fontScale,
      }),
    [periods, basis, series, kind, surface, palette, aspect, title, subtitle, ticker, labelEndpoints, fontScale],
  );

  // Scale the preview down to the panel width while the chart itself keeps its
  // true export dimensions, so what's exported matches what's shown.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const observer = new ResizeObserver(([entry]) => {
      setScale(Math.min(1, entry.contentRect.width / aspect.width));
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, [aspect.width]);

  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(null), 2200);
    return () => clearTimeout(timer);
  }, [status]);

  function download(href: string, filename: string) {
    const link = document.createElement("a");
    link.href = href;
    link.download = filename;
    link.click();
  }

  const baseName = `${ticker}-${selected.map((s) => s.split(":")[1]).join("-")}`.slice(0, 80);

  function exportPng() {
    const url = chartRef.current?.toPng(3);
    if (!url) return;
    download(url, `${baseName}.png`);
    setStatus("PNG downloaded at 3× resolution");
  }

  function exportSvg() {
    const svg = chartRef.current?.toSvg();
    if (!svg) return;
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    download(url, `${baseName}.svg`);
    URL.revokeObjectURL(url);
    setStatus("SVG downloaded (vector, editable in Illustrator/Figma)");
  }

  async function copyImage() {
    const url = chartRef.current?.toPng(3);
    if (!url) return;
    try {
      const blob = await (await fetch(url)).blob();
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      setStatus("Copied — paste straight into your slide");
    } catch {
      setStatus("Clipboard blocked by the browser; use Download PNG instead");
    }
  }

  function exportCsv() {
    const header = ["Period", ...series.map((s) => s.name)];
    const rows = periods.map((period, i) => [
      basis === "annual" ? `FY${period}` : period,
      ...series.map((s) => (s.values[i] === null ? "" : String(s.values[i]))),
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map((cell) => (/[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join(","))
      .join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    download(url, `${baseName}.csv`);
    URL.revokeObjectURL(url);
    setStatus("CSV downloaded");
  }

  function toggle(key: string) {
    setSelected((current) =>
      current.includes(key)
        ? current.filter((k) => k !== key)
        : // Past six series the palette can no longer keep hues distinguishable.
          current.length >= 6
          ? current
          : [...current, key],
    );
  }

  const grouped = CATALOG_GROUP_ORDER.map((group) => ({
    group,
    entries: catalog.entries.filter(
      (e) =>
        e.group === group &&
        (!filter.trim() || e.label.toLowerCase().includes(filter.trim().toLowerCase())),
    ),
  })).filter((g) => g.entries.length);

  return (
    <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
      {/* ------------------------------------------------ series picker */}
      <aside className="lg:max-h-[calc(100vh-160px)] lg:overflow-auto lg:pr-1">
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter metrics…"
          className="mb-3 w-full rounded border border-border bg-surface px-2.5 py-1.5 text-[13px] outline-none focus:border-accent"
        />
        <p className="mb-3 text-[11px] text-ink-faint">
          {selected.length} of 6 selected
          {facetCount > 1 && (
            <span className="mt-1 block text-ink-muted">
              Mixed units — shown as stacked panels, never a dual axis.
            </span>
          )}
        </p>

        {grouped.map(({ group, entries }) => (
          <div key={group} className="mb-4">
            <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">
              {group}
            </h3>
            <div className="space-y-0.5">
              {entries.map((entry) => {
                const active = selected.includes(entry.key);
                const index = selected.indexOf(entry.key);
                const swatch =
                  index >= 0
                    ? (surface === "dark" ? palette.dark : palette.light)[index % palette.light.length]
                    : null;
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onClick={() => toggle(entry.key)}
                    className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left text-[12.5px] transition-colors ${
                      active ? "bg-accent-soft text-ink" : "text-ink-muted hover:bg-surface"
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-sm border border-border-strong"
                      style={swatch ? { background: swatch, borderColor: swatch } : undefined}
                    />
                    <span className="truncate">{entry.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </aside>

      {/* ------------------------------------------------------- canvas */}
      <div>
        <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px]">
          <Segmented
            options={[
              { id: "annual", label: "Annual" },
              { id: "quarterly", label: "Quarterly" },
            ]}
            value={basis}
            onChange={(v) => {
              setBasis(v as "annual" | "quarterly");
              setCount(v === "annual" ? 10 : 12);
            }}
          />
          <Segmented options={KINDS} value={kind} onChange={(v) => setKind(v as ChartKind)} />
          <Segmented
            options={SURFACES}
            value={surface}
            onChange={(v) => setSurface(v as ChartSurface)}
          />
          <label className="flex items-center gap-2 text-ink-muted">
            Periods
            <input
              type="range"
              min={3}
              max={allPeriods.length}
              value={Math.min(count, allPeriods.length)}
              onChange={(e) => setCount(Number(e.target.value))}
              className="w-24 accent-accent"
            />
            <span className="tabular w-6">{periods.length}</span>
          </label>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px]">
          <Select
            label="Aspect"
            value={aspectId}
            onChange={setAspectId}
            options={ASPECTS.map((a) => ({ id: a.id, label: a.label }))}
          />
          <Select
            label="Palette"
            value={paletteId}
            onChange={setPaletteId}
            options={PALETTES.map((p) => ({ id: p.id, label: p.name }))}
          />
          <label className="flex items-center gap-2 text-ink-muted">
            Text size
            <input
              type="range"
              min={0.85}
              max={1.5}
              step={0.05}
              value={fontScale}
              onChange={(e) => setFontScale(Number(e.target.value))}
              className="w-20 accent-accent"
            />
          </label>
          <label className="flex items-center gap-1.5 text-ink-muted">
            <input
              type="checkbox"
              checked={labelEndpoints}
              onChange={(e) => setLabelEndpoints(e.target.checked)}
              className="accent-accent"
            />
            Label last point
          </label>
        </div>

        <div className="mb-3 grid gap-2 sm:grid-cols-2">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Chart title"
            className="rounded border border-border bg-surface px-2.5 py-1.5 text-[13px] outline-none focus:border-accent"
          />
          <input
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
            placeholder="Subtitle (optional)"
            className="rounded border border-border bg-surface px-2.5 py-1.5 text-[13px] outline-none focus:border-accent"
          />
        </div>

        <div
          ref={frameRef}
          className="overflow-hidden rounded-lg border border-border"
          style={{ height: aspect.height * scale }}
        >
          {series.length ? (
            // The chart renders at its true export dimensions and is scaled down
            // visually, so the preview is exactly what the exported file contains.
            <div
              style={{
                width: aspect.width,
                height: aspect.height,
                transform: `scale(${scale})`,
                transformOrigin: "top left",
              }}
            >
              <EChart ref={chartRef} option={option} className="h-full w-full" />
            </div>
          ) : (
            <div className="grid h-full place-items-center text-[13px] text-ink-muted">
              Select a metric to build a chart.
            </div>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button onClick={copyImage} primary>
            Copy image
          </Button>
          <Button onClick={exportPng}>Download PNG</Button>
          <Button onClick={exportSvg}>Download SVG</Button>
          <Button onClick={exportCsv}>Download CSV</Button>
          <Button onClick={() => setShowTable((v) => !v)}>
            {showTable ? "Hide" : "Show"} data table
          </Button>
          {status && <span className="text-[12px] text-ink-muted">{status}</span>}
        </div>

        {showTable && (
          <div className="mt-4 overflow-x-auto rounded-lg border border-border">
            <table className="w-full border-collapse text-[12.5px]">
              <thead>
                <tr className="border-b border-border bg-surface">
                  <th className="sticky-col px-3 py-2 text-left font-medium">Metric</th>
                  {periods.map((p) => (
                    <th key={p} className="tabular px-3 py-2 text-right font-medium">
                      {basis === "annual" ? `FY${p}` : p}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {series.map((s) => (
                  <tr key={s.name} className="border-b border-border last:border-0">
                    <td className="sticky-col px-3 py-1.5">{s.name}</td>
                    {s.values.map((v, i) => (
                      <td key={i} className="tabular px-3 py-1.5 text-right">
                        {valueFormatter(s.unit)(v)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function Segmented({
  options,
  value,
  onChange,
}: {
  options: Array<{ id: string; label: string }>;
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="inline-flex rounded border border-border bg-surface p-0.5">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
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

function Select({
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

function Button({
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
