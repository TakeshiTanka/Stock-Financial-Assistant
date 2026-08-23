import type { CompanyData } from "@/lib/company-data";
import { buildComparableCompany } from "@/lib/comps/analysis";
import type { ComparableCompany } from "@/lib/comps/types";
import { computeMetricSeries, METRIC_BY_KEY, shareBasisOf } from "@/lib/metrics";
import { buildCompanyOverview } from "@/lib/overview";
import { classifyCompany } from "@/lib/valuation/classification";

/** Server-only adapter from canonical CompanyOverview data to a serializable comps row. */
export function buildComparableCompanyFromData(data: CompanyData): ComparableCompany {
  const overview = buildCompanyOverview(data);
  const classification = classifyCompany(overview.profile);
  const periodKeys = data.financials.annual.map((period) => period.key);
  const ebitdaGrowthMetric = METRIC_BY_KEY.get("ebitdaGrowth");
  if (!ebitdaGrowthMetric) throw new Error("Canonical EBITDA growth metric is unavailable.");
  const ebitdaGrowth = computeMetricSeries(
    ebitdaGrowthMetric,
    data.financials.facts,
    periodKeys,
    shareBasisOf(data.financials, data.prices?.splits ?? null),
  ).at(-1) ?? null;
  const ebitda = overview.financial.operatingEarningsLabel === "EBITDA"
    ? overview.financial.operatingEarnings
    : null;

  return buildComparableCompany({
    ticker: overview.profile.ticker,
    companyName: overview.profile.name,
    classification: classification.type,
    classificationLabel: classification.label,
    fiscalPeriod: overview.latestPeriod?.key ?? null,
    fiscalPeriodEnd: overview.latestPeriod?.end ?? null,
    marketPriceAsOf: overview.market.priceAsOf,
    marketPriceSource: overview.market.priceSource,
    balanceSheetAsOf: overview.financial.balanceSheetAsOf,
    minorityInterest: data.balanceSheet?.minorityInterest ?? null,
    values: {
      price: overview.market.price,
      marketCap: overview.market.marketCap,
      enterpriseValue: overview.market.enterpriseValue,
      revenue: overview.financial.revenue,
      ebitda,
      ebit: overview.history.operatingIncome.at(-1) ?? null,
      netIncome: overview.financial.netIncome,
      dilutedEps: overview.history.dilutedEps.at(-1) ?? null,
      freeCashFlow: overview.financial.freeCashFlow,
      dilutedShares: overview.financial.dilutedShares,
      revenueGrowth: overview.growth.revenueYoy,
      ebitdaGrowth,
      epsGrowth: overview.growth.epsYoy,
      freeCashFlowGrowth: overview.growth.freeCashFlowYoy,
      grossMargin: overview.profitability.grossMargin,
      ebitdaMargin: overview.profitability.ebitdaMargin,
      operatingMargin: overview.profitability.operatingMargin,
      freeCashFlowMargin: overview.profitability.freeCashFlowMargin,
      roic: overview.profitability.returnOnInvestedCapital,
      netDebt: overview.financial.netDebt,
    },
  });
}
