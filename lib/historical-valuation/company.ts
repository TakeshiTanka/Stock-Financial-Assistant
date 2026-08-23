import { latestBalanceSheet } from "@/lib/balance-sheet";
import type { CompanyData } from "@/lib/company-data";
import { adjustShareCount, type SplitEvent } from "@/lib/corporate-actions";
import {
  buildHistoricalObservations,
  sampleMonthEndPrices,
} from "@/lib/historical-valuation/engine";
import {
  HISTORICAL_VALUATION_METRIC_IDS,
  type HistoricalBalanceState,
  type HistoricalFinancialState,
  type HistoricalValuationData,
  type HistoricalValuationViewModel,
} from "@/lib/historical-valuation/types";
import {
  computeMetricWithLineage,
  METRIC_BY_KEY,
  shareBasisOf,
} from "@/lib/metrics";
import type { FactTable, FactValue, Financials, LineItemKey, Period } from "@/lib/types";
import { classifyCompany } from "@/lib/valuation/classification";

const ANNUAL_FILING_ANCHORS: readonly LineItemKey[] = [
  "revenue",
  "netIncome",
  "operatingCashFlow",
  "totalAssets",
];

const BALANCE_TIMELINE_KEYS: readonly LineItemKey[] = [
  "cashAndEquivalents",
  "shortTermInvestments",
  "totalAssets",
  "totalLiabilities",
  "totalEquity",
  "totalDebt",
  "shortTermDebt",
  "longTermDebt",
  "minorityInterest",
  "sharesOutstanding",
];

function daysApart(left: string | undefined, right: string): number {
  if (!left) return Number.POSITIVE_INFINITY;
  return Math.abs(Date.parse(`${left}T00:00:00Z`) - Date.parse(`${right}T00:00:00Z`)) / 86_400_000;
}

/** The modal filing date among facts about the period, with earliest-date tie breaking. */
export function primaryAnnualFilingDate(
  financials: Pick<Financials, "facts">,
  period: Period,
): string | null {
  const counts = new Map<string, number>();
  for (const key of ANNUAL_FILING_ANCHORS) {
    const fact = financials.facts[key]?.[period.key];
    if (
      fact?.filed &&
      fact.form?.startsWith("10-K") &&
      daysApart(fact.end, period.end) <= 20
    ) {
      counts.set(fact.filed, (counts.get(fact.filed) ?? 0) + 1);
    }
  }
  const dates = [...counts.entries()].sort(
    ([leftDate, leftCount], [rightDate, rightCount]) =>
      rightCount - leftCount || leftDate.localeCompare(rightDate),
  );
  return dates[0]?.[0] ?? null;
}

function factAvailability(fact: FactValue | undefined): string | null {
  return fact?.filed && Number.isFinite(fact.value) ? fact.filed : null;
}

function lineageAvailability(input: {
  value: number | null;
  reads: Array<{ fact: FactValue | null }>;
}): string | null {
  if (input.value === null || input.reads.length === 0) return null;
  const dates = input.reads.map((read) => read.fact?.filed ?? null);
  if (dates.some((date) => date === null)) return null;
  return (dates as string[]).sort().at(-1) ?? null;
}

export function buildHistoricalFinancialStates(
  financials: Financials,
  splits: SplitEvent[] | null,
): HistoricalFinancialState[] {
  const basis = shareBasisOf(financials, splits);
  const metric = (key: "ebitda" | "freeCashFlow" | "dilutedEps") => {
    const definition = METRIC_BY_KEY.get(key);
    if (!definition) throw new Error(`Canonical ${key} metric is unavailable.`);
    return definition;
  };

  return financials.annual.flatMap((period, index) => {
    const filingDate = primaryAnnualFilingDate(financials, period);
    if (!filingDate) return [];
    const previous = index > 0 ? financials.annual[index - 1] : null;
    const ebitda = computeMetricWithLineage(
      metric("ebitda"), financials.facts, period.key, previous?.key ?? null, basis,
    );
    const freeCashFlow = computeMetricWithLineage(
      metric("freeCashFlow"), financials.facts, period.key, previous?.key ?? null, basis,
    );
    const dilutedEps = computeMetricWithLineage(
      metric("dilutedEps"), financials.facts, period.key, previous?.key ?? null, basis,
    );
    const dilutedSharesFact = financials.facts.sharesDiluted?.[period.key];
    const dilutedShares = adjustShareCount(
      dilutedSharesFact?.value ?? null,
      splits,
      period.end,
    );
    const revenueFact = financials.facts.revenue?.[period.key];
    const ebitFact = financials.facts.operatingIncome?.[period.key];

    return [{
      periodKey: period.key,
      periodLabel: `FY${period.fiscalYear}`,
      periodEnd: period.end,
      filingDate,
      values: {
        revenue: revenueFact?.value ?? null,
        ebitda: ebitda.value,
        ebit: ebitFact?.value ?? null,
        dilutedEps: dilutedEps.value,
        freeCashFlow: freeCashFlow.value,
        dilutedShares: dilutedShares.adjusted,
      },
      availableOn: {
        revenue: factAvailability(revenueFact),
        ebitda: lineageAvailability(ebitda),
        ebit: factAvailability(ebitFact),
        dilutedEps: lineageAvailability(dilutedEps),
        freeCashFlow: lineageAvailability(freeCashFlow),
        dilutedShares: factAvailability(dilutedSharesFact),
      },
      dilutedSharesReported: dilutedShares.reported,
      dilutedShareAdjustmentFactor: dilutedShares.factor,
      dilutedShareAdjustmentStatus: dilutedShares.status,
    }];
  }).sort((a, b) => a.filingDate.localeCompare(b.filingDate));
}

function factsAvailableOn(facts: FactTable, cutoff: string): FactTable {
  const filtered: FactTable = {};
  for (const [lineItem, series] of Object.entries(facts) as Array<
    [LineItemKey, Record<string, FactValue>]
  >) {
    const eligible = Object.fromEntries(
      Object.entries(series).filter(([, fact]) => Boolean(fact.filed && fact.filed <= cutoff)),
    );
    if (Object.keys(eligible).length > 0) filtered[lineItem] = eligible;
  }
  return filtered;
}

function periodHasFacts(facts: FactTable, period: Period, quarterly: boolean): boolean {
  const key = quarterly ? `Q:${period.key}` : period.key;
  return Object.values(facts).some((series) => series?.[key] !== undefined);
}

function financialsAvailableOn(financials: Financials, cutoff: string): Financials {
  const facts = factsAvailableOn(financials.facts, cutoff);
  return {
    ...financials,
    facts,
    annual: financials.annual.filter((period) => periodHasFacts(facts, period, false)),
    quarterly: financials.quarterly.filter((period) => periodHasFacts(facts, period, true)),
  };
}

function maxFiled(
  facts: FactTable,
  keys: readonly LineItemKey[],
  periodKey: string,
): string | null {
  return keys
    .map((key) => facts[key]?.[periodKey]?.filed ?? null)
    .filter((date): date is string => date !== null)
    .sort()
    .at(-1) ?? null;
}

function debtPeriodKey(
  financials: Financials,
  snapshot: NonNullable<ReturnType<typeof latestBalanceSheet>>,
): string {
  if (snapshot.debtAsOf === snapshot.asOf) {
    return snapshot.fiscalPeriod === "FY" ? snapshot.periodKey : `Q:${snapshot.periodKey}`;
  }
  const annual = financials.annual.find((period) => period.end === snapshot.debtAsOf);
  if (snapshot.debtForm.startsWith("10-K") && annual) return annual.key;
  const quarterly = financials.quarterly.find((period) => period.end === snapshot.debtAsOf);
  return quarterly ? `Q:${quarterly.key}` : annual?.key ?? snapshot.periodKey;
}

function balanceStateSignature(state: HistoricalBalanceState): string {
  return JSON.stringify({ ...state, availableOn: undefined });
}

export function buildHistoricalBalanceStates(
  financials: Financials,
  splits: SplitEvent[] | null,
): HistoricalBalanceState[] {
  const filingDates = [...new Set(
    BALANCE_TIMELINE_KEYS.flatMap((key) =>
      Object.values(financials.facts[key] ?? {}).flatMap((fact) => fact.filed ? [fact.filed] : []),
    ),
  )].sort();
  const states: HistoricalBalanceState[] = [];

  for (const availableOn of filingDates) {
    const eligible = financialsAvailableOn(financials, availableOn);
    const snapshot = latestBalanceSheet(eligible);
    if (!snapshot) continue;
    const periodKey = snapshot.fiscalPeriod === "FY"
      ? snapshot.periodKey
      : `Q:${snapshot.periodKey}`;
    const debtKey = debtPeriodKey(eligible, snapshot);
    const sharesFact = eligible.facts.sharesOutstanding?.[periodKey];
    const adjustedShares = adjustShareCount(
      snapshot.sharesOutstanding,
      splits,
      snapshot.asOf,
    );
    const state: HistoricalBalanceState = {
      availableOn,
      periodKey,
      periodEnd: snapshot.asOf,
      filingDate: maxFiled(
        eligible.facts,
        ["totalEquity", "cashAndEquivalents", "shortTermInvestments"],
        periodKey,
      ) ?? availableOn,
      debtPeriodKey: debtKey,
      debtPeriodEnd: snapshot.debtAsOf,
      debtFilingDate: maxFiled(
        eligible.facts,
        ["totalDebt", "shortTermDebt", "longTermDebt", "totalAssets", "totalLiabilities"],
        debtKey,
      ) ?? availableOn,
      cash: snapshot.cashAndInvestments,
      totalDebt: snapshot.totalDebt,
      netDebt: snapshot.netDebt,
      minorityInterest: snapshot.minorityInterest,
      sharesOutstanding: adjustedShares.adjusted,
      sharesReported: adjustedShares.reported,
      sharesFilingDate: sharesFact?.filed ?? null,
      shareAdjustmentFactor: adjustedShares.factor,
      shareAdjustmentStatus: adjustedShares.status,
      debtStatus: snapshot.debtStatus,
    };
    const previous = states.at(-1);
    if (!previous || balanceStateSignature(previous) !== balanceStateSignature(state)) states.push(state);
  }
  return states;
}

export function buildHistoricalValuationFromData(data: CompanyData): HistoricalValuationData {
  const classification = classifyCompany(data.financials.profile);
  const priceSource = data.prices?.source ?? "Market data unavailable";
  const prices = sampleMonthEndPrices(data.prices?.points ?? [], {
    price: data.prices?.latest ?? null,
    asOf: data.prices?.asOf ?? null,
  });
  const financialStates = buildHistoricalFinancialStates(
    data.financials,
    data.prices?.splits ?? null,
  );
  const balanceStates = buildHistoricalBalanceStates(
    data.financials,
    data.prices?.splits ?? null,
  );
  const observations = buildHistoricalObservations({
    ticker: data.financials.profile.ticker,
    companyName: data.financials.profile.name,
    classification: classification.type,
    classificationLabel: classification.label,
    marketPriceSource: priceSource,
    prices,
    financialStates,
    balanceStates,
  });
  const availableMetrics = HISTORICAL_VALUATION_METRIC_IDS.filter((metricId) =>
    observations.some((observation) => observation.multiples[metricId].status !== "notApplicable"),
  );
  const firstDate = observations[0]?.marketDate;
  const lastDate = observations.at(-1)?.marketDate;
  const maximumHistoryYears = firstDate && lastDate
    ? Math.max(0, (Date.parse(lastDate) - Date.parse(firstDate)) / (365.25 * 86_400_000))
    : 0;

  return {
    ticker: data.financials.profile.ticker,
    companyName: data.financials.profile.name,
    classification: classification.type,
    classificationLabel: classification.label,
    priceSource,
    sampling: "monthEndPlusLatest",
    availableMetrics,
    observations,
    methodology: {
      denominatorBasis: "latestCompletedFiscalYearAvailableOnMarketDate",
      shareBasis: "splitAdjustedToCurrentProviderBasis",
      balanceSheetBasis: "latestEligibleFiledSnapshotWithDebtCarryForward",
      maximumHistoryYears,
    },
  };
}

export function buildHistoricalValuationViewModel(
  data: HistoricalValuationData,
): HistoricalValuationViewModel {
  return {
    ticker: data.ticker,
    companyName: data.companyName,
    classification: data.classification,
    classificationLabel: data.classificationLabel,
    priceSource: data.priceSource,
    sampling: data.sampling,
    availableMetrics: data.availableMetrics,
    methodology: data.methodology,
    series: data.observations.map((observation) => ({
      marketDate: observation.marketDate,
      values: HISTORICAL_VALUATION_METRIC_IDS.map((metricId) => {
        const state = observation.multiples[metricId];
        return state.status === "valid" ? state.value : state.status;
      }),
    })),
    latestObservation: data.observations.at(-1) ?? null,
  };
}
