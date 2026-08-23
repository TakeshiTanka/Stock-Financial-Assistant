import type { SeriesUnit } from "@/lib/chart-theme";
import {
  CAPITAL_USES,
  CAPITAL_USE_LABELS,
  buildCapitalAllocation,
  type CapitalAllocationYear,
} from "@/lib/capital-allocation";
import { adjustPerShare, adjustShareCount, type SplitEvent } from "@/lib/corporate-actions";
import { METRICS, computeMetricSeries, shareBasisOf, type MetricFormat } from "@/lib/metrics";
import {
  buildQuarterlyCompanyFinancials,
  type QuarterlyMetricId,
} from "@/lib/quarterly";
import { CONCEPTS } from "@/lib/sec/concepts";
import type { Financials, LineItemKey } from "@/lib/types";

export interface CatalogEntry {
  key: string;
  label: string;
  group: string;
  unit: SeriesUnit;
  /**
   * Set when the series has been restated onto the current share basis. Charts
   * disclose this so a reader knows the figures differ from the filings.
   */
  splitAdjusted?: boolean;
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
export function buildSeriesCatalog(
  financials: Financials,
  splits: SplitEvent[] | null = null,
  marketCap: number | null = null,
): SeriesCatalog {
  const annualPeriods = financials.annual.map((p) => p.key);
  const quarterlyPeriods = financials.quarterly.map((p) => p.key);
  const entries: CatalogEntry[] = [];
  const basis = shareBasisOf(financials, splits);
  const quarterlyModel = buildQuarterlyCompanyFinancials(financials, splits, {
    limit: financials.quarterly.length,
  });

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

  // Per-share and share-count series are restated onto the current share basis.
  // A raw series spanning a split is not a series at all — NVIDIA's reported
  // diluted count steps 0.63B, 2.54B, 24.80B across two splits — so charts get
  // the analytical view while the statements keep the filings as-reported.
  if (splits !== null && splits.length > 0) {
    const perShareItems: Array<[LineItemKey, string]> = [
      ["epsDiluted", "EPS (Diluted)"],
      ["epsBasic", "EPS (Basic)"],
    ];
    const shareCountItems: Array<[LineItemKey, string]> = [
      ["sharesDiluted", "Weighted Avg Shares (Diluted)"],
      ["sharesBasic", "Weighted Avg Shares (Basic)"],
      ["sharesOutstanding", "Shares Outstanding"],
    ];

    const restate = (
      items: Array<[LineItemKey, string]>,
      adjust: typeof adjustPerShare,
      unit: SeriesUnit,
    ) => {
      for (const [key, label] of items) {
        const series = financials.facts[key];
        if (!series) continue;

        const at = (periods: typeof financials.annual, prefix: string) =>
          periods.map((p) => adjust(series[`${prefix}${p.key}`]?.value ?? null, splits, p.end).adjusted);

        const annual = at(financials.annual, "");
        const quarterly = at(financials.quarterly, "Q:");
        if (annual.every((v) => v === null) && quarterly.every((v) => v === null)) continue;

        entries.push({
          key: `adjusted:${key}`,
          label: `${label}, split adjusted`,
          group: "Split Adjusted",
          unit,
          splitAdjusted: true,
          annual,
          quarterly,
        });
      }
    };

    restate(perShareItems, adjustPerShare, "perShare");
    restate(shareCountItems, adjustShareCount, "ratio");
  }

  // Capital allocation joins the catalog through the same canonical resolver
  // the Capital tab uses, rather than a second set of formulas written for
  // charting. Annual only: these are financing and investing flows, and a
  // quarterly buyback yield struck on an annual market cap would be nonsense.
  const allocation = buildCapitalAllocation(financials, { marketCap, limit: annualPeriods.length });
  const byPeriod = new Map(allocation.years.map((year) => [year.periodKey, year]));
  interface AllocationSeries {
    key: string;
    label: string;
    unit: SeriesUnit;
    read: (year: CapitalAllocationYear) => number | null;
  }

  const allocationSeries: AllocationSeries[] = [
    ...CAPITAL_USES.map((use) => ({
      key: `capital:${use}`,
      label: CAPITAL_USE_LABELS[use],
      unit: "currency" as SeriesUnit,
      read: (year: CapitalAllocationYear) => year.uses[use],
    })),
    {
      key: "capital:capitalReturn",
      label: "Capital Returned to Shareholders",
      unit: "currency",
      read: (year) => year.capitalReturn,
    },
    {
      key: "capital:capexToRevenue",
      label: "Capex / Revenue",
      unit: "percent",
      read: (year) => year.capexToRevenue,
    },
    {
      key: "capital:buybackYield",
      label: "Buyback Yield",
      unit: "percent",
      read: (year) => year.buybackYield,
    },
    {
      key: "capital:capitalReturnYield",
      label: "Capital Return Yield",
      unit: "percent",
      read: (year) => year.capitalReturnYield,
    },
  ];

  for (const series of allocationSeries) {
    const annual = annualPeriods.map((period) => {
      const year = byPeriod.get(period);
      return year ? series.read(year) : null;
    });
    if (annual.every((v) => v === null)) continue;
    entries.push({
      key: series.key,
      label: series.label,
      group: "Capital Allocation",
      unit: series.unit,
      annual,
      // Empty rather than absent: the series exists, but not on this basis.
      quarterly: quarterlyPeriods.map(() => null),
    });
  }

  for (const metric of METRICS) {
    const annual = computeMetricSeries(metric, financials.facts, annualPeriods, basis);
    const quarterlyGrowth = new Map<string, QuarterlyMetricId>([
      ["revenueGrowth", "revenueYoy"],
      ["netIncomeGrowth", "netIncomeYoy"],
      ["epsGrowth", "dilutedEpsYoy"],
      ["fcfGrowth", "freeCashFlowYoy"],
    ]).get(metric.key);
    const quarterly =
      metric.group === "Growth"
        ? quarterlyGrowth
          ? quarterlyModel.series[quarterlyGrowth].values.map((point) => point.value)
          : quarterlyPeriods.map(() => null)
        : computeMetricSeries(
            metric,
            financials.facts,
            quarterlyPeriods.map((k) => `Q:${k}`),
            basis,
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

  entries.push({
    key: "quarterly:revenueQoq",
    label: "Revenue Growth (QoQ)",
    group: "Growth",
    unit: "percent",
    annual: annualPeriods.map(() => null),
    quarterly: quarterlyModel.series.revenueQoq.values.map((point) => point.value),
  });

  return { annualPeriods, quarterlyPeriods, entries };
}

export const CATALOG_GROUP_ORDER = [
  "Split Adjusted",
  "Income Statement",
  "Balance Sheet",
  "Cash Flow",
  "Profitability",
  "Growth",
  "Returns",
  "Liquidity & Leverage",
  "Per Share",
  "Capital Allocation",
];
