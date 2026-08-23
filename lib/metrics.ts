import {
  adjustPerShare,
  adjustShareCount,
  type AdjustedValue,
  type SplitEvent,
} from "@/lib/corporate-actions";
import type { FactTable, FactValue, LineItemKey, Period } from "@/lib/types";

export type MetricFormat = "percent" | "ratio" | "currency" | "perShare" | "multiple";

/** Line items denominated in shares, which a split multiplies. */
type ShareCountKey = Extract<
  LineItemKey,
  "sharesBasic" | "sharesDiluted" | "sharesOutstanding" | "coverPageShares"
>;

/** Line items denominated per share, which a split divides. */
type PerShareKey = Extract<LineItemKey, "epsBasic" | "epsDiluted">;

/**
 * What a metric needs to restate share-denominated figures onto today's basis.
 *
 * Carried explicitly rather than defaulted, because the two ways of having no
 * adjustment are not the same thing: a company that never split, and a company
 * whose split history could not be retrieved. `splits: null` is the second, and
 * every call site has to say which it means.
 */
export interface SplitBasis {
  splits: SplitEvent[] | null;
  /** Reporting date for a period key, against which splits are dated. */
  endOf: (periodKey: string) => string | null;
}

/**
 * A split basis built from a company's own periods.
 *
 * Keys are stored exactly as the fact table uses them — bare for annual,
 * `Q:`-prefixed for quarterly — so a metric series over either basis resolves
 * its reporting dates without the caller reformatting keys.
 */
export function shareBasisOf(
  periods: { annual: Period[]; quarterly: Period[] },
  splits: SplitEvent[] | null,
): SplitBasis {
  const ends = new Map<string, string>();
  for (const period of periods.annual) ends.set(period.key, period.end);
  for (const period of periods.quarterly) ends.set(`Q:${period.key}`, period.end);
  return { splits, endOf: (key) => ends.get(key) ?? null };
}

/**
 * A basis that performs no adjustment, for callers with no split history.
 *
 * Named so it reads as a deliberate choice at the call site rather than an
 * omitted argument.
 */
export const UNADJUSTED_BASIS: SplitBasis = { splits: null, endOf: () => null };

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

  /**
   * Share count for this period restated onto the current basis.
   *
   * Anything that compares periods, or divides a dollar figure by shares to
   * produce a series, has to read shares through here. Reported counts sit on
   * whatever basis was current when they were filed: NVIDIA's diluted count
   * steps 0.63B → 2.54B → 24.80B across two splits, so a raw year-over-year
   * change reads as a 900% issuance and a raw revenue-per-share series falls by
   * an order of magnitude in a year the business grew.
   */
  shares: (key: ShareCountKey) => number | null;
  prevShares: (key: ShareCountKey) => number | null;

  /** Per-share figure for this period restated onto the current basis. */
  perShare: (key: PerShareKey) => number | null;
  prevPerShare: (key: PerShareKey) => number | null;
}

/** The split transformation actually consumed by one metric input. */
export interface MetricSplitAdjustment {
  asOf: string;
  operation: "multiply" | "divide";
  result: AdjustedValue;
}

export interface MetricRead {
  lineItem: LineItemKey;
  period: string;
  fact: FactValue | null;
  splitAdjustment?: MetricSplitAdjustment;
}

/**
 * The diluted count, falling back to period-end shares outstanding.
 *
 * Both are read through the adjusted accessor. They are different measures —
 * one a weighted average over the period, the other an instant — and the
 * fallback is a last resort for filers that never tag a diluted denominator.
 */
const dilutedShares = (ctx: MetricContext): number | null =>
  ctx.shares("sharesDiluted") ?? ctx.shares("sharesOutstanding");

/**
 * The part of a metric context debt resolution actually reads.
 *
 * Narrower than the full context so the balance-sheet snapshot can call the
 * canonical formula without fabricating share accessors it has no use for.
 */
export type DebtContext = Pick<MetricContext, "get" | "filerReportsDebt">;

/**
 * Canonical debt and net debt for one period.
 *
 * The single formula both the ratio series and the balance-sheet snapshot use.
 * Two implementations previously disagreed: the snapshot treated an untagged
 * debt line on a complete balance sheet as an affirmative zero, while the ratio
 * returned null, so Arista showed net cash in its DCF and "—" on Overview.
 */
export function resolveNetDebt(ctx: DebtContext): {
  totalDebt: number | null;
  cash: number | null;
  netDebt: number | null;
  status: "reported" | "knownZero" | "missing";
} {
  const aggregateDebt = ctx.get("totalDebt");
  const shortTermDebt = ctx.get("shortTermDebt");
  const longTermDebt = ctx.get("longTermDebt");
  const componentDebt =
    shortTermDebt === null && longTermDebt === null
      ? null
      : (shortTermDebt ?? 0) + (longTermDebt ?? 0);
  // Aggregate debt overlaps the maturity buckets. Use whichever reported basis
  // is more complete; adding them would count the current portion twice.
  const reported =
    aggregateDebt === null
      ? componentDebt
      : componentDebt === null
        ? aggregateDebt
        : Math.max(aggregateDebt, componentDebt);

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
  return Boolean(facts.totalDebt || facts.shortTermDebt || facts.longTermDebt);
}

const div = (a: number | null, b: number | null): number | null => {
  if (a === null || b === null || b === 0) return null;
  return a / b;
};

/** Growth is only meaningful off a positive base — a swing from a loss is not a percentage. */
export const resolveGrowth = (current: number | null, previous: number | null): number | null => {
  if (current === null || previous === null || previous <= 0) return null;
  return current / previous - 1;
};

const addRequired = (left: number | null, right: number | null): number | null =>
  left === null || right === null ? null : left + right;

/**
 * Canonical free cash flow for reported historical periods.
 *
 * Both inputs are required. A missing CapEx fact is not evidence that the
 * company spent zero, so withholding FCF is the only faithful result. An
 * explicitly reported zero remains a valid input and therefore preserves OCF.
 */
export function resolveFreeCashFlow(
  operatingCashFlow: number | null,
  capex: number | null,
): number | null {
  if (operatingCashFlow === null || capex === null) return null;
  return operatingCashFlow - capex;
}

export const METRICS: MetricDef[] = [
  // ------------------------------------------------------- Profitability
  {
    key: "ebitda",
    label: "EBITDA",
    group: "Profitability",
    format: "currency",
    description: "Operating income + depreciation and amortization; both inputs are required",
    compute: ({ get }) => addRequired(get("operatingIncome"), get("depreciationAmortization")),
  },
  {
    key: "ebitdaMargin",
    label: "EBITDA Margin",
    group: "Profitability",
    format: "percent",
    description: "EBITDA ÷ revenue; EBITDA requires operating income and depreciation and amortization",
    compute: ({ get }) =>
      div(addRequired(get("operatingIncome"), get("depreciationAmortization")), get("revenue")),
  },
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
    compute: ({ get, prev }) => resolveGrowth(get("revenue"), prev("revenue")),
  },
  {
    key: "ebitdaGrowth",
    label: "EBITDA Growth (YoY)",
    group: "Growth",
    format: "percent",
    description:
      "Year-over-year change in EBITDA when both periods report operating income and depreciation and amortization",
    compute: ({ get, prev }) =>
      resolveGrowth(
        addRequired(get("operatingIncome"), get("depreciationAmortization")),
        addRequired(prev("operatingIncome"), prev("depreciationAmortization")),
      ),
  },
  {
    key: "netIncomeGrowth",
    label: "Net Income Growth (YoY)",
    group: "Growth",
    format: "percent",
    description: "Year-over-year change in net income",
    compute: ({ get, prev }) => resolveGrowth(get("netIncome"), prev("netIncome")),
  },
  {
    key: "epsGrowth",
    label: "Diluted EPS Growth (YoY)",
    group: "Growth",
    format: "percent",
    description: "Year-over-year change in diluted earnings per share, both years on the current share basis",
    // Read through the adjusted accessor because the two years can sit on
    // different share bases. NVIDIA reported $11.93 for FY2024 and $2.94 for
    // FY2025 either side of a 10-for-1 split: as filed that is a 75% collapse,
    // on one basis it is a 146% gain.
    compute: ({ perShare, prevPerShare }) => resolveGrowth(perShare("epsDiluted"), prevPerShare("epsDiluted")),
  },
  {
    key: "fcfGrowth",
    label: "Free Cash Flow Growth (YoY)",
    group: "Growth",
    format: "percent",
    description: "Year-over-year change in free cash flow when both periods have positive bases",
    compute: ({ get, prev }) =>
      resolveGrowth(
        resolveFreeCashFlow(get("operatingCashFlow"), get("capex")),
        resolveFreeCashFlow(prev("operatingCashFlow"), prev("capex")),
      ),
  },
  {
    key: "shareCountChange",
    label: "Share Count Change (YoY)",
    group: "Growth",
    format: "percent",
    description:
      "Change in diluted weighted-average shares on the current share basis — negative means buybacks shrank the count",
    compute: ({ shares, prevShares }) => resolveGrowth(shares("sharesDiluted"), prevShares("sharesDiluted")),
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
    compute: ({ get }) => resolveFreeCashFlow(get("operatingCashFlow"), get("capex")),
  },
  {
    key: "fcfMargin",
    label: "FCF Margin",
    group: "Cash Flow",
    format: "percent",
    description: "Free cash flow ÷ revenue",
    compute: ({ get }) => {
      const fcf = resolveFreeCashFlow(get("operatingCashFlow"), get("capex"));
      return div(fcf, get("revenue"));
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
    key: "fcfConversion",
    label: "Free Cash Flow Conversion",
    group: "Cash Flow",
    format: "percent",
    description: "Free cash flow ÷ net income when net income is positive",
    compute: ({ get }) => {
      const netIncome = get("netIncome");
      if (netIncome === null || netIncome <= 0) return null;
      return div(resolveFreeCashFlow(get("operatingCashFlow"), get("capex")), netIncome);
    },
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
  // Each divides a dollar figure — unaffected by splits — by a share count, so
  // the denominator alone decides whether the series is comparable across one.
  // On the reported basis a split makes the series jump by the split factor in
  // a single year; on the adjusted basis it is continuous.
  {
    key: "dilutedEps",
    label: "Diluted EPS (Split Adjusted)",
    group: "Per Share",
    format: "perShare",
    description: "Reported diluted earnings per share restated onto the current share basis",
    compute: ({ perShare }) => perShare("epsDiluted"),
  },
  {
    key: "bookValuePerShare",
    label: "Book Value / Share",
    group: "Per Share",
    format: "perShare",
    description: "Shareholders' equity ÷ diluted shares, on the current share basis",
    compute: (ctx) => div(ctx.get("totalEquity"), dilutedShares(ctx)),
  },
  {
    key: "fcfPerShare",
    label: "Free Cash Flow / Share",
    group: "Per Share",
    format: "perShare",
    description: "Free cash flow ÷ diluted shares, on the current share basis",
    compute: (ctx) => {
      const fcf = resolveFreeCashFlow(ctx.get("operatingCashFlow"), ctx.get("capex"));
      return div(fcf, dilutedShares(ctx));
    },
  },
  {
    key: "revenuePerShare",
    label: "Revenue / Share",
    group: "Per Share",
    format: "perShare",
    description: "Revenue ÷ diluted shares, on the current share basis",
    compute: (ctx) => div(ctx.get("revenue"), dilutedShares(ctx)),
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
  basis: SplitBasis,
): Array<number | null> {
  const reportsDebt = filerReportsDebt(facts);
  return periodKeys.map((key, index) => {
    const previousKey = index > 0 ? periodKeys[index - 1] : null;
    const ctx = buildContext(key, previousKey, basis, reportsDebt, (lineItem, period) =>
      facts[lineItem]?.[period]?.value ?? null,
    );
    try {
      const value = metric.compute(ctx);
      return value !== null && Number.isFinite(value) ? value : null;
    } catch {
      return null;
    }
  });
}

/**
 * Assemble the context a metric computes against.
 *
 * Shared by the plain series and the lineage-recording path so both see
 * identical values — a second copy of this wiring would let a cell's audit
 * trail disagree with the number printed above it.
 *
 * `read` is injected so the lineage path can observe every access without the
 * adjustment logic having to know it is being watched.
 */
function buildContext(
  periodKey: string,
  previousKey: string | null,
  basis: SplitBasis,
  reportsDebt: boolean,
  read: (lineItem: LineItemKey, period: string) => number | null,
  recordAdjustment?: (
    lineItem: LineItemKey,
    period: string,
    adjustment: MetricSplitAdjustment,
  ) => void,
): MetricContext {
  const restate = (
    adjust: typeof adjustShareCount,
    lineItem: LineItemKey,
    period: string | null,
  ): number | null => {
    if (period === null) return null;
    const reported = read(lineItem, period);
    const end = basis.endOf(period);
    // Without a reporting date there is nothing to date the splits against, so
    // the reported figure stands rather than being adjusted by a guess.
    if (end === null) return reported;
    const result = adjust(reported, basis.splits, end);
    recordAdjustment?.(lineItem, period, {
      asOf: end,
      operation: adjust === adjustShareCount ? "multiply" : "divide",
      result,
    });
    return result.adjusted;
  };

  return {
    get: (lineItem) => read(lineItem, periodKey),
    prev: (lineItem) => (previousKey ? read(lineItem, previousKey) : null),
    filerReportsDebt: reportsDebt,
    shares: (key) => restate(adjustShareCount, key, periodKey),
    prevShares: (key) => restate(adjustShareCount, key, previousKey),
    perShare: (key) => restate(adjustPerShare, key, periodKey),
    prevPerShare: (key) => restate(adjustPerShare, key, previousKey),
  };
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
  basis: SplitBasis,
): {
  value: number | null;
  /** Line items the metric touched, in access order, resolved or not. */
  reads: MetricRead[];
} {
  const reads: MetricRead[] = [];
  const seen = new Set<string>();
  const byKey = new Map<string, MetricRead>();

  const record = (lineItem: LineItemKey, period: string) => {
    const fact = facts[lineItem]?.[period] ?? null;
    const dedupeKey = `${lineItem}@${period}`;
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      const metricRead = { lineItem, period, fact };
      reads.push(metricRead);
      byKey.set(dedupeKey, metricRead);
    }
    return fact?.value ?? null;
  };

  const recordAdjustment = (
    lineItem: LineItemKey,
    period: string,
    adjustment: MetricSplitAdjustment,
  ) => {
    const metricRead = byKey.get(`${lineItem}@${period}`);
    if (metricRead) metricRead.splitAdjustment = adjustment;
  };

  const ctx = buildContext(
    periodKey,
    previousKey,
    basis,
    filerReportsDebt(facts),
    record,
    recordAdjustment,
  );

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

/** Compound annual growth between two positive observations a known number of years apart. */
export function compoundAnnualGrowth(
  start: number | null,
  end: number | null,
  years: number,
): number | null {
  if (
    start === null ||
    end === null ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start <= 0 ||
    end <= 0 ||
    years <= 0
  ) {
    return null;
  }
  return Math.pow(end / start, 1 / years) - 1;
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
    value: compoundAnnualGrowth(usable[firstIndex], usable[lastIndex], years),
    years,
  };
}
