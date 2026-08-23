import { balanceSheetAt } from "@/lib/balance-sheet";
import { adjustPerShare, type AdjustedValue, type SplitEvent } from "@/lib/corporate-actions";
import { resolveFreeCashFlow, resolveGrowth } from "@/lib/metrics";
import { durationDays } from "@/lib/sec/period";
import type { FactValue, Financials, LineItemKey, Period } from "@/lib/types";

export type QuarterlyValueStatus = "direct" | "derived" | "calculated" | "missing";
export type QuarterlySeriesFormat = "currency" | "percent" | "perShare";

export type QuarterlyMetricId =
  | "revenueYoy"
  | "revenueQoq"
  | "netIncomeYoy"
  | "dilutedEpsYoy"
  | "freeCashFlowYoy"
  | "grossMargin"
  | "operatingMargin"
  | "netMargin"
  | "freeCashFlow"
  | "fcfMargin"
  | "dilutedEpsAdjusted"
  | "cashAndInvestments"
  | "totalDebt"
  | "netDebt";

export const QUARTERLY_METRIC_IDS: QuarterlyMetricId[] = [
  "revenueYoy",
  "revenueQoq",
  "netIncomeYoy",
  "dilutedEpsYoy",
  "freeCashFlowYoy",
  "grossMargin",
  "operatingMargin",
  "netMargin",
  "freeCashFlow",
  "fcfMargin",
  "dilutedEpsAdjusted",
  "cashAndInvestments",
  "totalDebt",
  "netDebt",
];

export type QuarterlySeriesId = LineItemKey | QuarterlyMetricId;

export interface QuarterlyValue {
  value: number | null;
  status: QuarterlyValueStatus;
  fact?: FactValue;
  splitAdjustment?: AdjustedValue;
}

export interface QuarterlySeries {
  id: QuarterlySeriesId;
  label: string;
  format: QuarterlySeriesFormat;
  source:
    | { kind: "item"; key: LineItemKey }
    | { kind: "quarterlyMetric"; key: QuarterlyMetricId };
  values: QuarterlyValue[];
}

export interface QuarterlyPeriod {
  key: string;
  label: string;
  fiscalYear: number;
  fiscalPeriod: string;
  end: string;
  durationDays: number | null;
}

export interface QuarterlyTrend {
  id: "revenueYoy" | "operatingMargin" | "netMargin" | "fcfMargin";
  label: string;
  value: number | null;
  priorQuarter: number | null;
  change: number | null;
}

export interface QuarterlyCompanyFinancials {
  ticker: string;
  companyName: string;
  quarters: QuarterlyPeriod[];
  series: Record<QuarterlySeriesId, QuarterlySeries>;
  sections: {
    incomeStatement: QuarterlySeriesId[];
    cashFlow: QuarterlySeriesId[];
    balanceSheet: QuarterlySeriesId[];
  };
  trends: QuarterlyTrend[];
  latestQuarter: QuarterlyPeriod | null;
  splitsKnown: boolean;
}

const INCOME_ROWS: QuarterlySeriesId[] = [
  "revenue",
  "revenueYoy",
  "revenueQoq",
  "costOfRevenue",
  "grossProfit",
  "grossMargin",
  "operatingExpenses",
  "operatingIncome",
  "operatingMargin",
  "pretaxIncome",
  "netIncome",
  "netMargin",
  "epsBasic",
  "epsDiluted",
  "dilutedEpsAdjusted",
];

const CASH_FLOW_ROWS: QuarterlySeriesId[] = [
  "operatingCashFlow",
  "capex",
  "freeCashFlow",
  "fcfMargin",
];

const BALANCE_SHEET_ROWS: QuarterlySeriesId[] = [
  "cashAndEquivalents",
  "shortTermInvestments",
  "cashAndInvestments",
  "totalDebt",
  "netDebt",
  "totalAssets",
  "totalLiabilities",
  "totalEquity",
];

const LABELS: Partial<Record<QuarterlySeriesId, string>> = {
  revenue: "Revenue",
  revenueYoy: "Revenue Growth (YoY)",
  revenueQoq: "Revenue Growth (QoQ)",
  costOfRevenue: "Cost of Revenue",
  grossProfit: "Gross Profit",
  grossMargin: "Gross Margin",
  operatingExpenses: "Operating Expenses",
  operatingIncome: "Operating Income",
  operatingMargin: "Operating Margin",
  pretaxIncome: "Pretax Income",
  netIncome: "Net Income",
  netIncomeYoy: "Net Income Growth (YoY)",
  netMargin: "Net Margin",
  epsBasic: "Basic EPS (as reported)",
  epsDiluted: "Diluted EPS (as reported)",
  dilutedEpsAdjusted: "Diluted EPS (split adjusted)",
  dilutedEpsYoy: "Diluted EPS Growth (YoY)",
  operatingCashFlow: "Operating Cash Flow",
  capex: "Capital Expenditures",
  freeCashFlow: "Free Cash Flow",
  freeCashFlowYoy: "Free Cash Flow Growth (YoY)",
  fcfMargin: "Free Cash Flow Margin",
  cashAndEquivalents: "Cash & Equivalents",
  shortTermInvestments: "Short-Term Investments",
  cashAndInvestments: "Cash & Investments",
  totalDebt: "Total Debt",
  netDebt: "Net Debt / (Cash)",
  totalAssets: "Total Assets",
  totalLiabilities: "Total Liabilities",
  totalEquity: "Shareholders' Equity",
};

export const QUARTERLY_METRIC_FORMULAS: Record<QuarterlyMetricId, string> = {
  revenueYoy: "Current quarter revenue / same fiscal quarter prior year - 1",
  revenueQoq: "Current quarter revenue / immediately preceding fiscal quarter revenue - 1",
  netIncomeYoy: "Current quarter net income / same fiscal quarter prior year net income - 1",
  dilutedEpsYoy: "Split-adjusted diluted EPS / same fiscal quarter prior year split-adjusted diluted EPS - 1",
  freeCashFlowYoy: "Current quarter free cash flow / same fiscal quarter prior year free cash flow - 1",
  grossMargin: "Standalone quarter gross profit / standalone quarter revenue",
  operatingMargin: "Standalone quarter operating income / standalone quarter revenue",
  netMargin: "Standalone quarter net income / standalone quarter revenue",
  freeCashFlow: "Standalone quarter operating cash flow - standalone quarter capital expenditures",
  fcfMargin: "Standalone quarter free cash flow / standalone quarter revenue",
  dilutedEpsAdjusted: "Reported diluted EPS restated for stock splits effective after the quarter end",
  cashAndInvestments: "Quarter-end cash and equivalents + short-term investments",
  totalDebt: "Canonical quarter-end aggregate debt resolution",
  netDebt: "Canonical quarter-end total debt - cash and short-term investments",
};

export function quarterlyMetricLabel(id: QuarterlyMetricId): string {
  return LABELS[id] ?? id;
}

function labelFor(period: Period): string {
  return `${period.fiscalPeriod} '${String(period.fiscalYear).slice(-2)}`;
}

function rawValue(financials: Financials, key: LineItemKey, period: Period): QuarterlyValue {
  const fact = financials.facts[key]?.[`Q:${period.key}`];
  return fact
    ? { value: fact.value, status: fact.derived ? "derived" : "direct", fact }
    : { value: null, status: "missing" };
}

function calculatedValue(
  value: number | null,
  inputs: QuarterlyValue[],
  splitAdjustment?: AdjustedValue,
): QuarterlyValue {
  if (value === null || !Number.isFinite(value)) return { value: null, status: "missing" };
  return {
    value,
    status: inputs.some((input) => input.status === "derived") ? "derived" : "calculated",
    splitAdjustment,
  };
}

function ratio(numerator: QuarterlyValue, denominator: QuarterlyValue): QuarterlyValue {
  const value =
    numerator.value === null || denominator.value === null || denominator.value === 0
      ? null
      : numerator.value / denominator.value;
  return calculatedValue(value, [numerator, denominator]);
}

export function previousFiscalQuarter(period: Period): string {
  const quarter = Number(period.fiscalPeriod.slice(1));
  return quarter === 1
    ? `${period.fiscalYear - 1}-Q4`
    : `${period.fiscalYear}-Q${quarter - 1}`;
}

export function priorYearQuarter(period: Period): string {
  return `${period.fiscalYear - 1}-${period.fiscalPeriod}`;
}

function rawSeries(
  financials: Financials,
  periods: Period[],
  key: LineItemKey,
  format: QuarterlySeriesFormat = "currency",
): QuarterlySeries {
  return {
    id: key,
    label: LABELS[key] ?? key,
    format,
    source: { kind: "item", key },
    values: periods.map((period) => rawValue(financials, key, period)),
  };
}

function metricSeries(
  id: QuarterlyMetricId,
  format: QuarterlySeriesFormat,
  values: QuarterlyValue[],
): QuarterlySeries {
  return {
    id,
    label: LABELS[id] ?? id,
    format,
    source: { kind: "quarterlyMetric", key: id },
    values,
  };
}

function firstDuration(financials: Financials, period: Period): number | null {
  const key = `Q:${period.key}`;
  for (const lineItem of ["revenue", "operatingIncome", "netIncome", "operatingCashFlow"] as const) {
    const fact = financials.facts[lineItem]?.[key];
    if (fact?.start && fact.end) return durationDays({ start: fact.start, end: fact.end });
  }
  return null;
}

/**
 * Resolve the canonical quarterly analytical model before any React rendering.
 * The complete period history is evaluated first so a 12-quarter view can still
 * compare its first visible observation with the correct prior-year quarter.
 */
export function buildQuarterlyCompanyFinancials(
  financials: Financials,
  splits: SplitEvent[] | null,
  options: { limit?: number } = {},
): QuarterlyCompanyFinancials {
  const allPeriods = financials.quarterly;
  const byKey = new Map(allPeriods.map((period, index) => [period.key, index]));
  const series = {} as Record<QuarterlySeriesId, QuarterlySeries>;

  const addRaw = (
    key: LineItemKey,
    format: QuarterlySeriesFormat = "currency",
  ): QuarterlySeries => {
    const next = rawSeries(financials, allPeriods, key, format);
    series[key] = next;
    return next;
  };

  const revenue = addRaw("revenue");
  addRaw("costOfRevenue");
  const grossProfit = addRaw("grossProfit");
  addRaw("operatingExpenses");
  const operatingIncome = addRaw("operatingIncome");
  addRaw("pretaxIncome");
  const netIncome = addRaw("netIncome");
  addRaw("epsBasic", "perShare");
  const dilutedEps = addRaw("epsDiluted", "perShare");
  const operatingCashFlow = addRaw("operatingCashFlow");
  const capex = addRaw("capex");
  addRaw("cashAndEquivalents");
  addRaw("shortTermInvestments");
  addRaw("totalAssets");
  addRaw("totalLiabilities");
  addRaw("totalEquity");

  const freeCashFlowValues = allPeriods.map((_, index) =>
    calculatedValue(
      resolveFreeCashFlow(operatingCashFlow.values[index].value, capex.values[index].value),
      [operatingCashFlow.values[index], capex.values[index]],
    ),
  );
  series.freeCashFlow = metricSeries("freeCashFlow", "currency", freeCashFlowValues);

  const growthValues = (
    source: QuarterlyValue[],
    comparison: (period: Period) => string,
  ) =>
    allPeriods.map((period, index) => {
      const priorIndex = byKey.get(comparison(period));
      const prior = priorIndex === undefined ? { value: null, status: "missing" as const } : source[priorIndex];
      return calculatedValue(resolveGrowth(source[index].value, prior.value), [source[index], prior]);
    });

  series.revenueYoy = metricSeries(
    "revenueYoy",
    "percent",
    growthValues(revenue.values, priorYearQuarter),
  );
  series.revenueQoq = metricSeries(
    "revenueQoq",
    "percent",
    growthValues(revenue.values, previousFiscalQuarter),
  );
  series.netIncomeYoy = metricSeries(
    "netIncomeYoy",
    "percent",
    growthValues(netIncome.values, priorYearQuarter),
  );
  series.freeCashFlowYoy = metricSeries(
    "freeCashFlowYoy",
    "percent",
    growthValues(freeCashFlowValues, priorYearQuarter),
  );

  series.grossMargin = metricSeries(
    "grossMargin",
    "percent",
    allPeriods.map((_, index) => ratio(grossProfit.values[index], revenue.values[index])),
  );
  series.operatingMargin = metricSeries(
    "operatingMargin",
    "percent",
    allPeriods.map((_, index) => ratio(operatingIncome.values[index], revenue.values[index])),
  );
  series.netMargin = metricSeries(
    "netMargin",
    "percent",
    allPeriods.map((_, index) => ratio(netIncome.values[index], revenue.values[index])),
  );
  series.fcfMargin = metricSeries(
    "fcfMargin",
    "percent",
    allPeriods.map((_, index) => ratio(freeCashFlowValues[index], revenue.values[index])),
  );

  const adjustedEpsValues = allPeriods.map((period, index) => {
    const adjusted = adjustPerShare(dilutedEps.values[index].value, splits, period.end);
    return calculatedValue(adjusted.adjusted, [dilutedEps.values[index]], adjusted);
  });
  series.dilutedEpsAdjusted = metricSeries(
    "dilutedEpsAdjusted",
    "perShare",
    adjustedEpsValues,
  );
  series.dilutedEpsYoy = metricSeries(
    "dilutedEpsYoy",
    "percent",
    growthValues(adjustedEpsValues, priorYearQuarter),
  );

  const snapshots = allPeriods.map((period) => balanceSheetAt(financials, period, true));
  series.cashAndInvestments = metricSeries(
    "cashAndInvestments",
    "currency",
    snapshots.map((snapshot) => calculatedValue(snapshot?.cashAndInvestments ?? null, [])),
  );
  series.totalDebt = metricSeries(
    "totalDebt",
    "currency",
    snapshots.map((snapshot) => calculatedValue(snapshot?.totalDebt ?? null, [])),
  );
  series.netDebt = metricSeries(
    "netDebt",
    "currency",
    snapshots.map((snapshot) => calculatedValue(snapshot?.netDebt ?? null, [])),
  );

  const limit = Math.max(1, options.limit ?? 12);
  const offset = Math.max(0, allPeriods.length - limit);
  const periods = allPeriods.slice(offset);
  for (const entry of Object.values(series)) entry.values = entry.values.slice(offset);

  const quarters = periods.map((period) => ({
    key: period.key,
    label: labelFor(period),
    fiscalYear: period.fiscalYear,
    fiscalPeriod: period.fiscalPeriod,
    end: period.end,
    durationDays: firstDuration(financials, period),
  }));

  const trend = (
    id: QuarterlyTrend["id"],
    label: string,
  ): QuarterlyTrend => {
    const values = series[id].values;
    const value = values.at(-1)?.value ?? null;
    const priorQuarter = values.at(-2)?.value ?? null;
    return {
      id,
      label,
      value,
      priorQuarter,
      change: value === null || priorQuarter === null ? null : value - priorQuarter,
    };
  };

  return {
    ticker: financials.profile.ticker,
    companyName: financials.profile.name,
    quarters,
    series,
    sections: {
      incomeStatement: INCOME_ROWS,
      cashFlow: CASH_FLOW_ROWS,
      balanceSheet: BALANCE_SHEET_ROWS,
    },
    trends: [
      trend("revenueYoy", "Revenue Growth"),
      trend("operatingMargin", "Operating Margin"),
      trend("netMargin", "Net Margin"),
      trend("fcfMargin", "Free Cash Flow Margin"),
    ],
    latestQuarter: quarters.at(-1) ?? null,
    splitsKnown: splits !== null,
  };
}

export interface QuarterlyObservationCounts {
  direct: number;
  derived: number;
  missing: number;
}

/** Count source states across the core reported quarterly observations. */
export function quarterlyObservationCounts(
  model: QuarterlyCompanyFinancials,
): QuarterlyObservationCounts {
  const counts: QuarterlyObservationCounts = { direct: 0, derived: 0, missing: 0 };
  const keys: QuarterlySeriesId[] = [
    "revenue",
    "operatingIncome",
    "netIncome",
    "epsDiluted",
    "operatingCashFlow",
    "capex",
    "cashAndEquivalents",
    "totalAssets",
    "totalLiabilities",
    "totalEquity",
  ];
  for (const key of keys) {
    for (const point of model.series[key].values) {
      if (point.status === "direct") counts.direct += 1;
      else if (point.status === "derived") counts.derived += 1;
      else if (point.status === "missing") counts.missing += 1;
    }
  }
  return counts;
}
