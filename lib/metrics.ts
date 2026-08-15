import type { FactTable, FactValue, LineItemKey } from "@/lib/types";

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
  /**
   * Whether this filer reports debt anywhere in its annual filings.
   *
   * A single period cannot distinguish "no debt line" from "debt not tagged in
   * this filing", so the evidence has to come from the company as a whole. This
   * is the same test `lib/balance-sheet.ts` applies, shared so the historical
   * series and the point-in-time snapshot cannot disagree.
   */
  filerReportsDebt: boolean;
}

/**
 * Canonical debt and net debt for one period.
 *
 * The single formula both the ratio series and the balance-sheet snapshot use.
 * Two implementations previously disagreed: the snapshot treated an untagged
 * debt line on a complete balance sheet as an affirmative zero, while the ratio
 * returned null, so Arista showed net cash in its DCF and "—" on Overview.
 */
export function resolveNetDebt(ctx: MetricContext): {
  totalDebt: number | null;
  cash: number | null;
  netDebt: number | null;
  status: "reported" | "knownZero" | "missing";
} {
  const shortTermDebt = ctx.get("shortTermDebt");
  const longTermDebt = ctx.get("longTermDebt");
  const reported =
    shortTermDebt === null && longTermDebt === null
      ? null
      : (shortTermDebt ?? 0) + (longTermDebt ?? 0);

  const balanceSheetComplete =
    ctx.get("totalAssets") !== null && ctx.get("totalLiabilities") !== null;
  const knownZero = reported === null && !ctx.filerReportsDebt && balanceSheetComplete;

  const totalDebt = reported !== null ? reported : knownZero ? 0 : null;
  const status = reported !== null ? "reported" : knownZero ? "knownZero" : "missing";

  const cashAndEquivalents = ctx.get("cashAndEquivalents");
  const shortTermInvestments = ctx.get("shortTermInvestments");
  // Cash is required, not optional. Defaulting an unknown balance to zero
  // overstated net debt by the entire cash position with nothing on screen to
  // say the figure was built on a guess.
  const cash =
    cashAndEquivalents === null && shortTermInvestments === null
      ? null
      : (cashAndEquivalents ?? 0) + (shortTermInvestments ?? 0);

  return {
    totalDebt,
    cash,
    netDebt: totalDebt === null || cash === null ? null : totalDebt - cash,
    status,
  };
}

/**
 * Whether the filer reports debt in any period it has filed.
 *
 * Annual filings tag far more completely than interim ones, so absence in a
 * single period is not evidence of a debt-free balance sheet.
 */
export function filerReportsDebt(facts: FactTable): boolean {
  return Boolean(facts.shortTermDebt || facts.longTermDebt);
}

const div = (a: number | null, b: number | null): number | null => {
  if (a === null || b === null || b === 0) return null;
  return a / b;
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
    description: "Net income ÷ shareholders' equity. Not meaningful when equity is negative.",
    // A negative denominator flips the sign: a company losing money on negative
    // equity would show a positive return. The ratio has no interpretation here,
    // so it is withheld rather than rendered.
    compute: ({ get }) => {
      const equity = get("totalEquity");
      if (equity === null || equity <= 0) return null;
      return div(get("netIncome"), equity);
    },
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
    compute: (ctx) => {
      const { get } = ctx;
      const operating = get("operatingIncome");
      const equity = get("totalEquity");
      if (operating === null || equity === null || equity <= 0) return null;

      const taxRate = div(get("incomeTaxExpense"), get("pretaxIncome"));
      // Fall back to the 21% federal statutory rate when the effective rate is
      // unusable (loss years produce meaningless or negative rates).
      const rate = taxRate !== null && taxRate >= 0 && taxRate < 0.6 ? taxRate : 0.21;

      // Invested capital uses the canonical debt resolution, so a filer whose
      // debt is untagged is refused rather than silently given a smaller
      // denominator and an inflated return.
      const { totalDebt } = resolveNetDebt(ctx);
      if (totalDebt === null) return null;

      const invested = totalDebt + equity;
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
    compute: (ctx) => div(resolveNetDebt(ctx).totalDebt, ctx.get("totalEquity")),
  },
  {
    key: "netDebt",
    label: "Net Debt",
    group: "Liquidity & Leverage",
    format: "currency",
    description: "Total debt less cash and short-term investments",
    compute: (ctx) => resolveNetDebt(ctx).netDebt,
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
      filerReportsDebt: filerReportsDebt(facts),
    };
    try {
      const value = metric.compute(ctx);
      return value !== null && Number.isFinite(value) ? value : null;
    } catch {
      return null;
    }
  });
}

/**
 * Evaluate a metric while recording which line items it read.
 *
 * The inputs are captured by instrumenting the context rather than declared
 * alongside each metric. A hand-maintained input list is a second statement of
 * the formula and drifts from `compute` the first time anyone edits one and not
 * the other; recording actual reads cannot disagree with the calculation.
 *
 * Reads that found nothing are recorded too, with a null fact. When a metric
 * cannot be computed, the most useful answer is which input was absent — a
 * gross margin that renders as a dash should be able to say that gross profit
 * was never tagged, rather than showing an empty explanation.
 */
export function computeMetricWithLineage(
  metric: MetricDef,
  facts: FactTable,
  periodKey: string,
  previousKey: string | null,
): {
  value: number | null;
  /** Line items the metric touched, in access order, resolved or not. */
  reads: Array<{ lineItem: LineItemKey; period: string; fact: FactValue | null }>;
} {
  const reads: Array<{ lineItem: LineItemKey; period: string; fact: FactValue | null }> = [];
  const seen = new Set<string>();

  const record = (lineItem: LineItemKey, period: string) => {
    const fact = facts[lineItem]?.[period] ?? null;
    const dedupeKey = `${lineItem}@${period}`;
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      reads.push({ lineItem, period, fact });
    }
    return fact?.value ?? null;
  };

  const ctx: MetricContext = {
    get: (lineItem) => record(lineItem, periodKey),
    prev: (lineItem) => (previousKey ? record(lineItem, previousKey) : null),
    filerReportsDebt: filerReportsDebt(facts),
  };

  let value: number | null = null;
  try {
    const computed = metric.compute(ctx);
    value = computed !== null && Number.isFinite(computed) ? computed : null;
  } catch {
    value = null;
  }

  return { value, reads };
}

export interface CagrResult {
  /** Compound annual growth rate as a decimal, or null when not computable. */
  value: number | null;
  /** Number of years actually spanned, so the label can say "7y" rather than "10y". */
  years: number;
}

/**
 * Compound annual growth rate between the first and last usable observations.
 *
 * The span is derived from the positions of those observations rather than from
 * the length of the array. Taking the caller's period count instead produced
 * materially wrong figures whenever a series began with gaps or zeros: NextEra
 * reported 5.90% against an actual 7.65%, and Rivian 114.70% against 214.59%,
 * because both series start with periods carrying no usable revenue while the
 * caller still passed the full window length as the exponent.
 *
 * Only positive values are usable — a compound rate from a zero or negative
 * base is undefined, not merely large.
 */
export function cagr(values: Array<number | null>): CagrResult {
  const usable = values.map((v) => (v !== null && Number.isFinite(v) && v > 0 ? v : null));
  const firstIndex = usable.findIndex((v) => v !== null);
  if (firstIndex === -1) return { value: null, years: 0 };

  let lastIndex = -1;
  for (let i = usable.length - 1; i >= 0; i--) {
    if (usable[i] !== null) {
      lastIndex = i;
      break;
    }
  }

  const years = lastIndex - firstIndex;
  if (years <= 0) return { value: null, years: 0 };

  return {
    value: Math.pow(usable[lastIndex]! / usable[firstIndex]!, 1 / years) - 1,
    years,
  };
}
