import type { FactTable, LineItemKey } from "@/lib/types";

export type MetricFormat = "percent" | "ratio" | "currency" | "perShare" | "multiple";

export interface MetricDef {
  key: string;
  label: string;
  group: "Profitability" | "Growth" | "Returns" | "Liquidity & Leverage" | "Cash Flow" | "Per Share";
  format: MetricFormat;
  description: string;
  /** Compute from a single period; `prev` is the preceding period when available. */
  compute: (ctx: MetricContext) => number | null;
}

export interface MetricContext {
  get: (key: LineItemKey) => number | null;
  prev: (key: LineItemKey) => number | null;
}

const div = (a: number | null, b: number | null): number | null => {
  if (a === null || b === null || b === 0) return null;
  return a / b;
};

const sum = (...values: Array<number | null>): number | null => {
  const present = values.filter((v): v is number => v !== null);
  return present.length ? present.reduce((a, b) => a + b, 0) : null;
};

/** Growth is only meaningful off a positive base — a swing from a loss is not a percentage. */
const growth = (current: number | null, previous: number | null): number | null => {
  if (current === null || previous === null || previous <= 0) return null;
  return current / previous - 1;
};

export const METRICS: MetricDef[] = [
  // ------------------------------------------------------- Profitability
  {
    key: "grossMargin",
    label: "Gross Margin",
    group: "Profitability",
    format: "percent",
    description: "Gross profit ÷ revenue",
    compute: ({ get }) => div(get("grossProfit"), get("revenue")),
  },
  {
    key: "operatingMargin",
    label: "Operating Margin",
    group: "Profitability",
    format: "percent",
    description: "Operating income ÷ revenue",
    compute: ({ get }) => div(get("operatingIncome"), get("revenue")),
  },
  {
    key: "netMargin",
    label: "Net Margin",
    group: "Profitability",
    format: "percent",
    description: "Net income ÷ revenue",
    compute: ({ get }) => div(get("netIncome"), get("revenue")),
  },
  {
    key: "effectiveTaxRate",
    label: "Effective Tax Rate",
    group: "Profitability",
    format: "percent",
    description: "Income tax expense ÷ pretax income",
    compute: ({ get }) => div(get("incomeTaxExpense"), get("pretaxIncome")),
  },
  {
    key: "rndIntensity",
    label: "R&D as % of Revenue",
    group: "Profitability",
    format: "percent",
    description: "Research and development expense ÷ revenue",
    compute: ({ get }) => div(get("researchAndDevelopment"), get("revenue")),
  },
  {
    key: "sbcIntensity",
    label: "SBC as % of Revenue",
    group: "Profitability",
    format: "percent",
    description: "Stock-based compensation ÷ revenue",
    compute: ({ get }) => div(get("stockBasedCompensation"), get("revenue")),
  },

  // -------------------------------------------------------------- Growth
  {
    key: "revenueGrowth",
    label: "Revenue Growth (YoY)",
    group: "Growth",
    format: "percent",
    description: "Year-over-year change in revenue",
    compute: ({ get, prev }) => growth(get("revenue"), prev("revenue")),
  },
  {
    key: "netIncomeGrowth",
    label: "Net Income Growth (YoY)",
    group: "Growth",
    format: "percent",
    description: "Year-over-year change in net income",
    compute: ({ get, prev }) => growth(get("netIncome"), prev("netIncome")),
  },
  {
    key: "epsGrowth",
    label: "Diluted EPS Growth (YoY)",
    group: "Growth",
    format: "percent",
    description: "Year-over-year change in diluted earnings per share",
    compute: ({ get, prev }) => growth(get("epsDiluted"), prev("epsDiluted")),
  },
  {
    key: "shareCountChange",
    label: "Share Count Change (YoY)",
    group: "Growth",
    format: "percent",
    description: "Change in diluted weighted-average shares — negative means buybacks shrank the count",
    compute: ({ get, prev }) => growth(get("sharesDiluted"), prev("sharesDiluted")),
  },

  // ------------------------------------------------------------- Returns
  {
    key: "roe",
    label: "Return on Equity",
    group: "Returns",
    format: "percent",
    description: "Net income ÷ shareholders' equity",
    compute: ({ get }) => div(get("netIncome"), get("totalEquity")),
  },
  {
    key: "roa",
    label: "Return on Assets",
    group: "Returns",
    format: "percent",
    description: "Net income ÷ total assets",
    compute: ({ get }) => div(get("netIncome"), get("totalAssets")),
  },
  {
    key: "roic",
    label: "Return on Invested Capital",
    group: "Returns",
    format: "percent",
    description: "After-tax operating profit ÷ (total debt + equity)",
    compute: ({ get }) => {
      const operating = get("operatingIncome");
      if (operating === null) return null;
      const taxRate = div(get("incomeTaxExpense"), get("pretaxIncome"));
      // Fall back to the 21% federal statutory rate when the effective rate is
      // unusable (loss years produce meaningless or negative rates).
      const rate = taxRate !== null && taxRate >= 0 && taxRate < 0.6 ? taxRate : 0.21;
      const invested = sum(get("shortTermDebt"), get("longTermDebt"), get("totalEquity"));
      return div(operating * (1 - rate), invested);
    },
  },
  {
    key: "assetTurnover",
    label: "Asset Turnover",
    group: "Returns",
    format: "ratio",
    description: "Revenue ÷ total assets",
    compute: ({ get }) => div(get("revenue"), get("totalAssets")),
  },

  // ------------------------------------------------- Liquidity & Leverage
  {
    key: "currentRatio",
    label: "Current Ratio",
    group: "Liquidity & Leverage",
    format: "ratio",
    description: "Current assets ÷ current liabilities",
    compute: ({ get }) => div(get("totalCurrentAssets"), get("totalCurrentLiabilities")),
  },
  {
    key: "debtToEquity",
    label: "Debt / Equity",
    group: "Liquidity & Leverage",
    format: "ratio",
    description: "Total debt ÷ shareholders' equity",
    compute: ({ get }) => div(sum(get("shortTermDebt"), get("longTermDebt")), get("totalEquity")),
  },
  {
    key: "netDebt",
    label: "Net Debt",
    group: "Liquidity & Leverage",
    format: "currency",
    description: "Total debt less cash and short-term investments",
    compute: ({ get }) => {
      const debt = sum(get("shortTermDebt"), get("longTermDebt"));
      if (debt === null) return null;
      const liquid = sum(get("cashAndEquivalents"), get("shortTermInvestments")) ?? 0;
      return debt - liquid;
    },
  },
  {
    key: "interestCoverage",
    label: "Interest Coverage",
    group: "Liquidity & Leverage",
    format: "multiple",
    description: "Operating income ÷ interest expense",
    compute: ({ get }) => div(get("operatingIncome"), get("interestExpense")),
  },
  {
    key: "equityRatio",
    label: "Equity / Assets",
    group: "Liquidity & Leverage",
    format: "percent",
    description: "Shareholders' equity ÷ total assets",
    compute: ({ get }) => div(get("totalEquity"), get("totalAssets")),
  },

  // ----------------------------------------------------------- Cash Flow
  {
    key: "freeCashFlow",
    label: "Free Cash Flow",
    group: "Cash Flow",
    format: "currency",
    description: "Operating cash flow less capital expenditures",
    compute: ({ get }) => {
      const ocf = get("operatingCashFlow");
      if (ocf === null) return null;
      return ocf - (get("capex") ?? 0);
    },
  },
  {
    key: "fcfMargin",
    label: "FCF Margin",
    group: "Cash Flow",
    format: "percent",
    description: "Free cash flow ÷ revenue",
    compute: ({ get }) => {
      const ocf = get("operatingCashFlow");
      if (ocf === null) return null;
      return div(ocf - (get("capex") ?? 0), get("revenue"));
    },
  },
  {
    key: "cashConversion",
    label: "Cash Conversion",
    group: "Cash Flow",
    format: "percent",
    description: "Operating cash flow ÷ net income",
    compute: ({ get }) => div(get("operatingCashFlow"), get("netIncome")),
  },
  {
    key: "capexIntensity",
    label: "Capex as % of Revenue",
    group: "Cash Flow",
    format: "percent",
    description: "Capital expenditures ÷ revenue",
    compute: ({ get }) => div(get("capex"), get("revenue")),
  },

  // ----------------------------------------------------------- Per Share
  {
    key: "bookValuePerShare",
    label: "Book Value / Share",
    group: "Per Share",
    format: "perShare",
    description: "Shareholders' equity ÷ diluted shares",
    compute: ({ get }) => div(get("totalEquity"), get("sharesDiluted") ?? get("sharesOutstanding")),
  },
  {
    key: "fcfPerShare",
    label: "Free Cash Flow / Share",
    group: "Per Share",
    format: "perShare",
    description: "Free cash flow ÷ diluted shares",
    compute: ({ get }) => {
      const ocf = get("operatingCashFlow");
      if (ocf === null) return null;
      return div(ocf - (get("capex") ?? 0), get("sharesDiluted") ?? get("sharesOutstanding"));
    },
  },
  {
    key: "revenuePerShare",
    label: "Revenue / Share",
    group: "Per Share",
    format: "perShare",
    description: "Revenue ÷ diluted shares",
    compute: ({ get }) => div(get("revenue"), get("sharesDiluted") ?? get("sharesOutstanding")),
  },
];

export const METRIC_BY_KEY = new Map(METRICS.map((m) => [m.key, m]));

export function metricGroups(): Array<{ group: MetricDef["group"]; metrics: MetricDef[] }> {
  const order: MetricDef["group"][] = [
    "Profitability",
    "Growth",
    "Returns",
    "Cash Flow",
    "Liquidity & Leverage",
    "Per Share",
  ];
  return order.map((group) => ({ group, metrics: METRICS.filter((m) => m.group === group) }));
}

/**
 * Evaluate one metric across a period series.
 * `periodKeys` must be ordered oldest to newest so year-over-year lookups work.
 */
export function computeMetricSeries(
  metric: MetricDef,
  facts: FactTable,
  periodKeys: string[],
): Array<number | null> {
  return periodKeys.map((key, index) => {
    const previousKey = index > 0 ? periodKeys[index - 1] : null;
    const ctx: MetricContext = {
      get: (lineItem) => facts[lineItem]?.[key]?.value ?? null,
      prev: (lineItem) => (previousKey ? facts[lineItem]?.[previousKey]?.value ?? null : null),
    };
    try {
      const value = metric.compute(ctx);
      return value !== null && Number.isFinite(value) ? value : null;
    } catch {
      return null;
    }
  });
}

/** Compound annual growth rate between the first and last non-null value. */
export function cagr(values: Array<number | null>, years: number): number | null {
  const first = values.find((v) => v !== null && v > 0);
  const last = [...values].reverse().find((v) => v !== null && v > 0);
  if (first === undefined || last === undefined || years <= 0) return null;
  return Math.pow(last! / first!, 1 / years) - 1;
}
