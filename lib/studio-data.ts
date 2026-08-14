import type { SeriesUnit } from "@/lib/chart-theme";
import { METRICS, computeMetricSeries, type MetricFormat } from "@/lib/metrics";
import { CONCEPTS } from "@/lib/sec/concepts";
import type { Financials } from "@/lib/types";

export interface CatalogEntry {
  key: string;
  label: string;
  group: string;
  unit: SeriesUnit;
  /** Values aligned to `annualPeriods`, oldest first. */
  annual: Array<number | null>;
  /** Values aligned to `quarterlyPeriods`, oldest first. */
  quarterly: Array<number | null>;
}

export interface SeriesCatalog {
  annualPeriods: string[];
  quarterlyPeriods: string[];
  entries: CatalogEntry[];
}

const STATEMENT_GROUP: Record<string, string> = {
  income: "Income Statement",
  balance: "Balance Sheet",
  cashflow: "Cash Flow",
};

function unitForMetric(format: MetricFormat): SeriesUnit {
  if (format === "percent") return "percent";
  if (format === "currency") return "currency";
  if (format === "perShare") return "perShare";
  return "ratio";
}

/**
 * Flatten filings and computed ratios into one selectable list.
 *
 * Everything the chart studio can plot lives here, so raw line items and derived
 * metrics are chosen the same way and carry the unit that determines which of
 * them may legitimately share an axis.
 */
export function buildSeriesCatalog(financials: Financials): SeriesCatalog {
  const annualPeriods = financials.annual.map((p) => p.key);
  const quarterlyPeriods = financials.quarterly.map((p) => p.key);
  const entries: CatalogEntry[] = [];

  for (const concept of CONCEPTS) {
    const series = financials.facts[concept.key];
    if (!series) continue;

    const annual = annualPeriods.map((key) => series[key]?.value ?? null);
    const quarterly = quarterlyPeriods.map((key) => series[`Q:${key}`]?.value ?? null);
    if (annual.every((v) => v === null) && quarterly.every((v) => v === null)) continue;

    entries.push({
      key: `item:${concept.key}`,
      label: concept.label,
      group: STATEMENT_GROUP[concept.statement] ?? "Other",
      unit:
        concept.unit === "USD/shares" ? "perShare" : concept.unit === "shares" ? "ratio" : "currency",
      annual,
      quarterly,
    });
  }

  for (const metric of METRICS) {
    const annual = computeMetricSeries(metric, financials.facts, annualPeriods);
    const quarterly = computeMetricSeries(
      metric,
      financials.facts,
      quarterlyPeriods.map((k) => `Q:${k}`),
    );
    if (annual.every((v) => v === null) && quarterly.every((v) => v === null)) continue;

    entries.push({
      key: `metric:${metric.key}`,
      label: metric.label,
      group: metric.group,
      unit: unitForMetric(metric.format),
      annual,
      quarterly,
    });
  }

  return { annualPeriods, quarterlyPeriods, entries };
}

export const CATALOG_GROUP_ORDER = [
  "Income Statement",
  "Balance Sheet",
  "Cash Flow",
  "Profitability",
  "Growth",
  "Returns",
  "Liquidity & Leverage",
  "Per Share",
];
