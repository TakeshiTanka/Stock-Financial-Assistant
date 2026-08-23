import { NextResponse } from "next/server";
import { loadCompany } from "@/lib/company-data";
import { buildHistoricalValuationFromData } from "@/lib/historical-valuation/company";
import { buildHistoricalValuationLineage } from "@/lib/historical-valuation/provenance";
import { HISTORICAL_VALUATION_METRIC_IDS, type HistoricalValuationMetricId } from "@/lib/historical-valuation/types";
import { buildMetricLineage } from "@/lib/lineage";
import { METRIC_BY_KEY, shareBasisOf } from "@/lib/metrics";
import { buildDerivedFactLineage, fromFact } from "@/lib/provenance";
import { buildQuarterlyMetricLineage } from "@/lib/quarterly-lineage";
import { QUARTERLY_METRIC_IDS, type QuarterlyMetricId } from "@/lib/quarterly";
import { formatLineItem } from "@/lib/format";
import { CONCEPT_BY_KEY } from "@/lib/sec/concepts";
import type { LineItemKey } from "@/lib/types";

/**
 * Provenance detail for a single cell, fetched when the user opens it.
 *
 * Statement and ratio tables render hundreds of cells, and embedding the full
 * audit trail for each one put 600KB into the ratios payload and 443KB into
 * financials — for detail almost none of which is ever opened. Tables now ship
 * identifiers only and ask for the record on demand.
 *
 * Reads the same cached financials the page did, so answering costs a cache
 * read rather than a new SEC request.
 */
export const revalidate = 3600;
export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const ticker = params.get("ticker");
  const period = params.get("period");
  const lineItem = params.get("item") as LineItemKey | null;
  const metricKey = params.get("metric");
  const quarterlyMetricKey = params.get("quarterlyMetric") as QuarterlyMetricId | null;
  const historicalKey = params.get("historical") as HistoricalValuationMetricId | null;

  if (!ticker || !period) {
    return NextResponse.json({ error: "ticker and period are required" }, { status: 400 });
  }
  if (
    !/^[A-Za-z0-9][A-Za-z0-9.-]{0,11}$/.test(ticker) ||
    period.length > 64 ||
    (lineItem?.length ?? 0) > 64 ||
    (metricKey?.length ?? 0) > 64 ||
    (quarterlyMetricKey?.length ?? 0) > 64 ||
    (historicalKey?.length ?? 0) > 64
  ) {
    return NextResponse.json({ error: "invalid parameters" }, { status: 400 });
  }

  try {
    // The same loader the page used, so a cell's audit trail is computed on
    // exactly the inputs that produced the number displayed in it — including
    // the split history behind any share-denominated figure.
    const company = await loadCompany(ticker);
    const { financials, prices } = company;
    if (historicalKey) {
      if (!HISTORICAL_VALUATION_METRIC_IDS.includes(historicalKey)) {
        return NextResponse.json({ error: "unknown historical metric" }, { status: 404 });
      }
      const historical = buildHistoricalValuationFromData(company);
      const observation = historical.observations.find((point) => point.marketDate === period);
      if (!observation) {
        return NextResponse.json({ error: "unknown historical observation" }, { status: 404 });
      }
      const response = NextResponse.json({
        lineage: buildHistoricalValuationLineage(company, observation, historicalKey),
      });
      response.headers.set("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
      return response;
    }
    const quarterly = period.startsWith("Q:");
    const bareKey = quarterly ? period.slice(2) : period;
    const periods = quarterly ? financials.quarterly : financials.annual;
    const index = periods.findIndex((p) => p.key === bareKey);
    if (index === -1) {
      return NextResponse.json({ error: "unknown period" }, { status: 404 });
    }
    const resolved = periods[index];

    if (quarterlyMetricKey) {
      if (!quarterly) {
        return NextResponse.json({ error: "quarterly metric requires a quarterly period" }, { status: 400 });
      }
      if (!QUARTERLY_METRIC_IDS.includes(quarterlyMetricKey)) {
        return NextResponse.json({ error: "unknown quarterly metric" }, { status: 404 });
      }
      const response = NextResponse.json({
        lineage: buildQuarterlyMetricLineage(
          financials,
          prices?.splits ?? null,
          quarterlyMetricKey,
          resolved,
          { cik: financials.profile.cik },
        ),
      });
      response.headers.set("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
      return response;
    }

    // A calculated metric: return the formula and every input's provenance.
    if (metricKey) {
      const metric = METRIC_BY_KEY.get(metricKey);
      if (!metric) return NextResponse.json({ error: "unknown metric" }, { status: 404 });

      const response = NextResponse.json({
        lineage: buildMetricLineage(
          metric,
          financials.facts,
          resolved,
          index > 0 ? periods[index - 1] : null,
          shareBasisOf(financials, prices?.splits ?? null),
          { quarterly, cik: financials.profile.cik },
        ),
      });
      response.headers.set("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
      return response;
    }

    // A reported line item: return the fact's own record.
    if (lineItem) {
      const concept = CONCEPT_BY_KEY.get(lineItem);
      const fact = financials.facts[lineItem]?.[period];
      const derived = fact
        ? buildDerivedFactLineage(concept?.label ?? lineItem, lineItem, fact, {
            cik: financials.profile.cik,
          })
        : null;
      if (derived) {
        const response = NextResponse.json({ lineage: derived });
        response.headers.set("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
        return response;
      }
      const response = NextResponse.json({
        entry: fromFact(concept?.label ?? lineItem, fact, {
          formatted: formatLineItem(fact?.value ?? null, concept?.unit),
          unit:
            concept?.unit === "USD/shares"
              ? "perShare"
              : concept?.unit === "shares"
                ? "shares"
                : "USD",
          lineItem,
          period: resolved,
          periodLabel: resolved.fiscalPeriod === "FY" ? `FY${resolved.fiscalYear}` : resolved.key,
          cik: financials.profile.cik,
        }),
      });
      response.headers.set("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
      return response;
    }

    return NextResponse.json({ error: "item or metric is required" }, { status: 400 });
  } catch (error) {
    console.error("Provenance lookup failed:", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ error: "lookup_failed" }, { status: 502 });
  }
}
