import {
  buildCapitalAllocation,
  buildShareCountHistory,
  type CapitalAllocation,
  type ShareCountHistory,
} from "@/lib/capital-allocation";
import type { CompanyData } from "@/lib/company-data";
import { formatCurrency, formatPercent } from "@/lib/format";
import {
  METRIC_BY_KEY,
  compoundAnnualGrowth,
  computeMetricSeries,
  shareBasisOf,
} from "@/lib/metrics";
import { buildAnchor, buildHistory, deriveDefaults } from "@/lib/valuation/inputs";
import { runDcf } from "@/lib/valuation/dcf";
import { buildScenarios, SCENARIO_ORDER } from "@/lib/valuation/scenarios";
import { classifyCompany } from "@/lib/valuation/classification";
import type { Period, PriceHistory } from "@/lib/types";
import type { ScenarioId } from "@/lib/valuation/types";

export interface PriceRange {
  low: number;
  high: number;
  start: string;
  end: string;
}

export interface TradingMultiples {
  priceToEarnings: number | null;
  enterpriseValueToRevenue: number | null;
  enterpriseValueToEbitda: number | null;
  priceToFreeCashFlow: number | null;
  freeCashFlowYield: number | null;
}

export interface ResearchSignal {
  id:
    | "revenue"
    | "margin"
    | "shares"
    | "fcfConversion"
    | "leverage"
    | "capitalReturn";
  title: string;
  detail: string;
  basis: string;
  direction: "improving" | "deteriorating" | "neutral";
}

export interface ResearchSignalInputs {
  revenueGrowth: Array<number | null>;
  operatingMargin: Array<number | null>;
  shareCountChange: number | null;
  buybacks: number | null;
  fcfConversion: number | null;
  netDebt: Array<number | null>;
  capitalReturn: Array<number | null>;
}

export interface OverviewDcf {
  impliedSharePrice: number;
  upside: number | null;
  wacc: number;
  terminalGrowth: number;
  terminalValueShare: number;
  fallbackDrivers: string[];
  warningCount: number;
  scenarios: Array<{
    id: ScenarioId;
    label: string;
    impliedSharePrice: number | null;
    upside: number | null;
  }>;
}

export interface CompanyOverview {
  profile: CompanyData["financials"]["profile"];
  latestPeriod: Period | null;
  market: {
    price: number | null;
    priceAsOf: string | null;
    priceSource: string | null;
    marketCap: number | null;
    enterpriseValue: number | null;
    enterpriseValueStatus: string | null;
    change1y: number | null;
    range52Week: PriceRange | null;
  };
  financial: {
    revenue: number | null;
    operatingEarningsLabel: "EBITDA" | "Operating Income";
    operatingEarnings: number | null;
    netIncome: number | null;
    operatingCashFlow: number | null;
    freeCashFlow: number | null;
    dilutedShares: number | null;
    cashAndInvestments: number | null;
    debt: number | null;
    netDebt: number | null;
    netDebtStatus: string | null;
    balanceSheetAsOf: string | null;
    debtAsOf: string | null;
  };
  growth: {
    revenueYoy: number | null;
    revenue3yCagr: number | null;
    revenue5yCagr: number | null;
    epsYoy: number | null;
    freeCashFlowYoy: number | null;
    dilutedSharesYoy: number | null;
  };
  profitability: {
    grossMargin: number | null;
    ebitdaMargin: number | null;
    operatingMargin: number | null;
    netMargin: number | null;
    freeCashFlowMargin: number | null;
    returnOnEquity: number | null;
    returnOnAssets: number | null;
    returnOnInvestedCapital: number | null;
  };
  capitalStructure: {
    netDebtToEbitda: number | null;
    debtToEquity: number | null;
    status: string | null;
  };
  valuation: TradingMultiples & {
    dcf: OverviewDcf | null;
    dcfStatus: string;
  };
  capitalAllocation: CapitalAllocation;
  shareCounts: ShareCountHistory;
  history: {
    periods: Period[];
    revenue: Array<number | null>;
    revenueGrowth: Array<number | null>;
    operatingIncome: Array<number | null>;
    operatingCashFlow: Array<number | null>;
    netIncome: Array<number | null>;
    freeCashFlow: Array<number | null>;
    dilutedEps: Array<number | null>;
    dilutedEpsReported: Array<number | null>;
    grossMargin: Array<number | null>;
    operatingMargin: Array<number | null>;
    netMargin: Array<number | null>;
    freeCashFlowMargin: Array<number | null>;
    dilutedShares: Array<number | null>;
    dilutedSharesReported: Array<number | null>;
  };
  signals: ResearchSignal[];
}

/** Trailing range anchored to the last observed close, not to the server clock. */
export function trailingPriceRange(
  prices: Pick<PriceHistory, "points" | "asOf"> | null,
  days = 365,
): PriceRange | null {
  if (!prices?.points.length) return null;
  const end = prices.asOf ?? prices.points.at(-1)?.date ?? null;
  if (!end) return null;

  const endTime = Date.parse(`${end}T00:00:00Z`);
  if (!Number.isFinite(endTime)) return null;
  const startTime = endTime - days * 24 * 60 * 60 * 1_000;
  const points = prices.points.filter((point) => {
    const time = Date.parse(`${point.date}T00:00:00Z`);
    return (
      Number.isFinite(time) &&
      Number.isFinite(point.close) &&
      time >= startTime &&
      time <= endTime
    );
  });
  if (!points.length) return null;

  return {
    low: Math.min(...points.map((point) => point.close)),
    high: Math.max(...points.map((point) => point.close)),
    start: points[0].date,
    end: points.at(-1)!.date,
  };
}

function validMultiple(numerator: number | null, denominator: number | null): number | null {
  if (
    numerator === null ||
    denominator === null ||
    !Number.isFinite(numerator) ||
    !Number.isFinite(denominator) ||
    numerator <= 0 ||
    denominator <= 0
  ) {
    return null;
  }
  return numerator / denominator;
}

/** Trading multiples with economically meaningless denominators withheld. */
export function buildTradingMultiples(input: {
  marketCap: number | null;
  enterpriseValue: number | null;
  revenue: number | null;
  ebitda: number | null;
  netIncome: number | null;
  freeCashFlow: number | null;
}): TradingMultiples {
  return {
    priceToEarnings: validMultiple(input.marketCap, input.netIncome),
    enterpriseValueToRevenue: validMultiple(input.enterpriseValue, input.revenue),
    enterpriseValueToEbitda: validMultiple(input.enterpriseValue, input.ebitda),
    priceToFreeCashFlow: validMultiple(input.marketCap, input.freeCashFlow),
    freeCashFlowYield: validMultiple(input.freeCashFlow, input.marketCap),
  };
}

function lastPair(values: Array<number | null>): [number, number] | null {
  const previous = values.at(-2) ?? null;
  const current = values.at(-1) ?? null;
  return previous === null || current === null ? null : [previous, current];
}

function pointChange(value: number): string {
  return `${value >= 0 ? "+" : ""}${(value * 100).toFixed(1)} pts`;
}

/** Deterministic observations. Each one carries the calculation used to produce it. */
export function buildResearchSignals(input: ResearchSignalInputs): ResearchSignal[] {
  const signals: ResearchSignal[] = [];

  const revenue = lastPair(input.revenueGrowth);
  if (revenue) {
    const [previous, current] = revenue;
    const change = current - previous;
    signals.push({
      id: "revenue",
      title:
        change >= 0.01
          ? "Revenue growth accelerated"
          : change <= -0.01
            ? "Revenue growth decelerated"
            : "Revenue growth held steady",
      detail: `YoY growth moved from ${formatPercent(previous)} to ${formatPercent(current)} (${pointChange(change)}).`,
      basis: "Current revenue / prior-year revenue - 1, compared with the preceding YoY rate.",
      direction: change >= 0.01 ? "improving" : change <= -0.01 ? "deteriorating" : "neutral",
    });
  }

  const margin = lastPair(input.operatingMargin);
  if (margin) {
    const [previous, current] = margin;
    const change = current - previous;
    signals.push({
      id: "margin",
      title:
        change >= 0.005
          ? "Operating margin expanded"
          : change <= -0.005
            ? "Operating margin contracted"
            : "Operating margin was stable",
      detail: `Operating margin moved from ${formatPercent(previous)} to ${formatPercent(current)} (${pointChange(change)}).`,
      basis: "Operating income / revenue for each fiscal year.",
      direction: change >= 0.005 ? "improving" : change <= -0.005 ? "deteriorating" : "neutral",
    });
  }

  if (input.shareCountChange !== null) {
    const change = input.shareCountChange;
    const repurchased = input.buybacks !== null && input.buybacks > 0;
    signals.push({
      id: "shares",
      title:
        change >= 0.005
          ? repurchased
            ? "Buybacks did not offset dilution"
            : "Diluted share count increased"
          : change <= -0.005
            ? repurchased
              ? "Buybacks reduced share count"
              : "Diluted share count decreased"
            : "Diluted share count was stable",
      detail: `Split-adjusted diluted shares changed ${formatPercent(change)} YoY${repurchased ? ` while repurchases totaled ${formatCurrency(input.buybacks)}` : ""}.`,
      basis: "Current diluted weighted-average shares / prior-year adjusted shares - 1.",
      direction: change <= -0.005 ? "improving" : change >= 0.005 ? "deteriorating" : "neutral",
    });
  }

  if (input.fcfConversion !== null) {
    const conversion = input.fcfConversion;
    signals.push({
      id: "fcfConversion",
      title:
        conversion >= 1
          ? "Free cash flow exceeded earnings"
          : conversion >= 0.75
            ? "Free cash flow tracked earnings"
            : conversion >= 0
              ? "Free cash flow trailed earnings"
              : "Earnings did not convert to free cash flow",
      detail: `Free cash flow conversion was ${formatPercent(conversion)} in the latest fiscal year.`,
      basis: "Free cash flow / net income; shown only when net income is positive.",
      direction: conversion >= 1 ? "improving" : conversion >= 0.75 ? "neutral" : "deteriorating",
    });
  }

  const leverage = lastPair(input.netDebt);
  if (leverage) {
    const [previous, current] = leverage;
    const change = current - previous;
    const stable = Math.abs(change) <= Math.max(Math.abs(previous) * 0.01, 1);
    const movedToCash = previous >= 0 && current < 0;
    const movedToDebt = previous < 0 && current >= 0;
    signals.push({
      id: "leverage",
      title: movedToCash
        ? "Balance sheet moved to net cash"
        : movedToDebt
          ? "Balance sheet moved to net debt"
          : stable
            ? "Net leverage was stable"
            : change < 0
              ? "Net debt declined"
              : "Net debt increased",
      detail: `Net debt moved from ${formatCurrency(previous)} to ${formatCurrency(current)}. Negative values represent net cash.`,
      basis: "Total debt - cash and short-term investments, compared across adjacent fiscal years.",
      direction: stable ? "neutral" : change < 0 ? "improving" : "deteriorating",
    });
  }

  const capitalReturn = lastPair(input.capitalReturn);
  if (capitalReturn && capitalReturn[0] > 0) {
    const [previous, current] = capitalReturn;
    const change = current / previous - 1;
    signals.push({
      id: "capitalReturn",
      title:
        change >= 0.1
          ? "Capital returns increased"
          : change <= -0.1
            ? "Capital returns decreased"
            : "Capital returns were stable",
      detail: `Buybacks plus dividends moved from ${formatCurrency(previous)} to ${formatCurrency(current)} (${formatPercent(change)}).`,
      basis: "Reported share repurchases plus dividends paid for each fiscal year.",
      direction: change >= 0.1 ? "improving" : change <= -0.1 ? "deteriorating" : "neutral",
    });
  }

  return signals;
}

function exactFiscalCagr(
  periods: Period[],
  values: Array<number | null>,
  years: number,
): number | null {
  const latest = periods.at(-1);
  const end = values.at(-1) ?? null;
  if (!latest) return null;
  const startIndex = periods.findIndex((period) => period.fiscalYear === latest.fiscalYear - years);
  if (startIndex < 0) return null;
  return compoundAnnualGrowth(values[startIndex] ?? null, end, years);
}

function buildOverviewDcf(data: CompanyData): { dcf: OverviewDcf | null; status: string } {
  const anchor = buildAnchor(data);
  if (anchor.classification.dcfApplicability !== "appropriate") {
    return {
      dcf: null,
      status: `Withheld for ${anchor.classification.label.toLowerCase()}: a standard unlevered DCF is ${anchor.classification.dcfApplicability === "caution" ? "a use-with-caution method" : "generally inappropriate"}.`,
    };
  }

  const history = buildHistory(data.financials, 5);
  const { assumptions: drivers, fallbacks } = deriveDefaults(history);
  const scenarios = buildScenarios(drivers);
  const assumptions = scenarios.base.assumptions;
  const outcome = runDcf(anchor, assumptions);
  if (!outcome.ok) {
    return {
      dcf: null,
      status: `Unavailable: ${outcome.missing.map((item) => item.label.toLowerCase()).join(", ")}.`,
    };
  }

  if (outcome.result.impliedSharePrice <= 0) {
    return {
      dcf: null,
      status: "Withheld: the illustrative enterprise value does not support a positive equity value after the net-debt bridge.",
    };
  }

  return {
    dcf: {
      impliedSharePrice: outcome.result.impliedSharePrice,
      upside: outcome.result.upside,
      wacc: assumptions.wacc,
      terminalGrowth: assumptions.terminalGrowth,
      terminalValueShare: outcome.result.terminalValueShare,
      fallbackDrivers: fallbacks,
      warningCount: outcome.result.warnings.length,
      scenarios: SCENARIO_ORDER.map((id) => {
        const scenario = scenarios[id];
        const scenarioOutcome = runDcf(anchor, scenario.assumptions);
        const valid = scenarioOutcome.ok && scenarioOutcome.result.impliedSharePrice > 0;
        return {
          id,
          label: scenario.label,
          impliedSharePrice: valid ? scenarioOutcome.result.impliedSharePrice : null,
          upside: valid ? scenarioOutcome.result.upside : null,
        };
      }),
    },
    status: "Illustrative base case using derived operating drivers and a stand-in discount rate.",
  };
}

/** Build the complete institutional overview from canonical financial engines. */
export function buildCompanyOverview(data: CompanyData): CompanyOverview {
  const { financials, prices, balanceSheet } = data;
  const classification = classifyCompany(financials.profile);
  const enterpriseAnalysisAvailable = ![
    "bank",
    "insurance",
    "brokerDealer",
    "otherFinancial",
  ].includes(classification.type);
  const enterpriseValueStatus = enterpriseAnalysisAvailable
    ? null
    : `Withheld for ${classification.label.toLowerCase()}: financing and operations are not cleanly separable.`;
  const periods = financials.annual;
  const periodKeys = periods.map((period) => period.key);
  const basis = shareBasisOf(financials, prices?.splits ?? null);
  const metricCache = new Map<string, Array<number | null>>();
  const latestPeriod = periods.at(-1) ?? null;
  const latestKey = latestPeriod?.key ?? null;
  const fact = (key: keyof typeof financials.facts) =>
    latestKey ? financials.facts[key]?.[latestKey]?.value ?? null : null;

  const series = (key: string) => {
    const cached = metricCache.get(key);
    if (cached) return cached;
    const metric = METRIC_BY_KEY.get(key);
    if (!metric) throw new Error(`Unknown overview metric: ${key}`);
    const values = computeMetricSeries(metric, financials.facts, periodKeys, basis);
    metricCache.set(key, values);
    return values;
  };
  const revenue = periods.map((period) => financials.facts.revenue?.[period.key]?.value ?? null);
  const operatingIncomeHistory = periods.map(
    (period) => financials.facts.operatingIncome?.[period.key]?.value ?? null,
  );
  const operatingCashFlowHistory = periods.map(
    (period) => financials.facts.operatingCashFlow?.[period.key]?.value ?? null,
  );
  const netIncome = periods.map((period) => financials.facts.netIncome?.[period.key]?.value ?? null);
  const freeCashFlow = series("freeCashFlow");
  const revenueGrowth = series("revenueGrowth");
  const operatingMargin = series("operatingMargin");
  const netDebt = series("netDebt");
  const shareCountChange = series("shareCountChange").at(-1) ?? null;
  const fcfConversion = series("fcfConversion").at(-1) ?? null;
  const latestAnnualNetDebt = enterpriseAnalysisAvailable ? (netDebt.at(-1) ?? null) : null;

  const operatingIncome = fact("operatingIncome");
  const ebitda = series("ebitda").at(-1) ?? null;
  const operatingEarnings = ebitda ?? operatingIncome;
  const operatingEarningsLabel = ebitda === null ? "Operating Income" : "EBITDA";
  const canonicalNetDebt = enterpriseAnalysisAvailable ? (balanceSheet?.netDebt ?? null) : null;

  const capitalAllocation = buildCapitalAllocation(financials, {
    marketCap: data.marketCap,
    marketCapAsOf: prices?.asOf ?? null,
    limit: 10,
  });
  const shareCounts = buildShareCountHistory(financials, prices?.splits ?? null, { limit: 10 });
  const latestDilutedShares = shareCounts.years.at(-1)?.adjusted.sharesDiluted ?? null;
  const latestAllocation = capitalAllocation.years.at(-1) ?? null;
  const dilutedSharesByYear = new Map(
    shareCounts.years.map((year) => [year.fiscalYear, year.adjusted.sharesDiluted]),
  );
  const dcf = buildOverviewDcf(data);

  const recentPeriods = periods.slice(-10);
  const recentStart = periods.length - recentPeriods.length;
  const sliceRecent = (values: Array<number | null>) => values.slice(recentStart);

  return {
    profile: financials.profile,
    latestPeriod,
    market: {
      price: prices?.latest ?? null,
      priceAsOf: prices?.asOf ?? null,
      priceSource: prices?.source ?? null,
      marketCap: data.marketCap,
      enterpriseValue: enterpriseAnalysisAvailable ? data.enterpriseValue : null,
      enterpriseValueStatus,
      change1y: prices?.change1y ?? null,
      range52Week: trailingPriceRange(prices),
    },
    financial: {
      revenue: fact("revenue"),
      operatingEarningsLabel,
      operatingEarnings,
      netIncome: fact("netIncome"),
      operatingCashFlow: fact("operatingCashFlow"),
      freeCashFlow: freeCashFlow.at(-1) ?? null,
      dilutedShares: latestDilutedShares,
      cashAndInvestments: balanceSheet?.cashAndInvestments ?? null,
      debt: balanceSheet?.totalDebt ?? null,
      netDebt: canonicalNetDebt,
      netDebtStatus: enterpriseValueStatus,
      balanceSheetAsOf: balanceSheet?.asOf ?? null,
      debtAsOf: balanceSheet?.debtAsOf ?? null,
    },
    growth: {
      revenueYoy: revenueGrowth.at(-1) ?? null,
      revenue3yCagr: exactFiscalCagr(periods, revenue, 3),
      revenue5yCagr: exactFiscalCagr(periods, revenue, 5),
      epsYoy: series("epsGrowth").at(-1) ?? null,
      freeCashFlowYoy: series("fcfGrowth").at(-1) ?? null,
      dilutedSharesYoy: shareCountChange,
    },
    profitability: {
      grossMargin: series("grossMargin").at(-1) ?? null,
      ebitdaMargin: series("ebitdaMargin").at(-1) ?? null,
      operatingMargin: operatingMargin.at(-1) ?? null,
      netMargin: series("netMargin").at(-1) ?? null,
      freeCashFlowMargin: series("fcfMargin").at(-1) ?? null,
      returnOnEquity: series("roe").at(-1) ?? null,
      returnOnAssets: series("roa").at(-1) ?? null,
      returnOnInvestedCapital: series("roic").at(-1) ?? null,
    },
    capitalStructure: {
      netDebtToEbitda:
        latestAnnualNetDebt !== null && ebitda !== null && ebitda > 0
          ? latestAnnualNetDebt / ebitda
          : null,
      debtToEquity: enterpriseAnalysisAvailable
        ? (series("debtToEquity").at(-1) ?? null)
        : null,
      status: enterpriseValueStatus,
    },
    valuation: {
      ...buildTradingMultiples({
        marketCap: data.marketCap,
        enterpriseValue: enterpriseAnalysisAvailable ? data.enterpriseValue : null,
        revenue: fact("revenue"),
        ebitda,
        netIncome: fact("netIncome"),
        freeCashFlow: enterpriseAnalysisAvailable ? (freeCashFlow.at(-1) ?? null) : null,
      }),
      dcf: dcf.dcf,
      dcfStatus: dcf.status,
    },
    capitalAllocation,
    shareCounts,
    history: {
      periods: recentPeriods,
      revenue: sliceRecent(revenue),
      revenueGrowth: sliceRecent(revenueGrowth),
      operatingIncome: sliceRecent(operatingIncomeHistory),
      operatingCashFlow: sliceRecent(operatingCashFlowHistory),
      netIncome: sliceRecent(netIncome),
      freeCashFlow: sliceRecent(freeCashFlow),
      dilutedEps: sliceRecent(series("dilutedEps")),
      dilutedEpsReported: recentPeriods.map(
        (period) => financials.facts.epsDiluted?.[period.key]?.value ?? null,
      ),
      grossMargin: sliceRecent(series("grossMargin")),
      operatingMargin: sliceRecent(operatingMargin),
      netMargin: sliceRecent(series("netMargin")),
      freeCashFlowMargin: sliceRecent(series("fcfMargin")),
      dilutedShares: recentPeriods.map(
        (period) => dilutedSharesByYear.get(period.fiscalYear) ?? null,
      ),
      dilutedSharesReported: recentPeriods.map(
        (period) => shareCounts.years.find((year) => year.fiscalYear === period.fiscalYear)?.reported.sharesDiluted ?? null,
      ),
    },
    signals: buildResearchSignals({
      revenueGrowth,
      operatingMargin,
      shareCountChange,
      buybacks: latestAllocation?.uses.buybacks ?? null,
      fcfConversion,
      netDebt: enterpriseAnalysisAvailable ? netDebt : netDebt.map(() => null),
      // A trend needs both components in both years. The allocation table can
      // faithfully show one reported component, but comparing partial totals
      // would turn a disclosure gap into an apparent change in policy.
      capitalReturn: capitalAllocation.years.map((year) =>
        year.uses.buybacks === null || year.uses.dividends === null
          ? null
          : year.capitalReturn,
      ),
    }),
  };
}
