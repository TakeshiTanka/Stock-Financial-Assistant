import { NextResponse } from "next/server";
import { loadCompany } from "@/lib/company-data";
import { buildMetricLineage } from "@/lib/lineage";
import { METRIC_BY_KEY, shareBasisOf } from "@/lib/metrics";
import { fromFact } from "@/lib/provenance";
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

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const ticker = params.get("ticker");
  const period = params.get("period");
  const lineItem = params.get("item") as LineItemKey | null;
  const metricKey = params.get("metric");

  if (!ticker || !period) {
    return NextResponse.json({ error: "ticker and period are required" }, { status: 400 });
  }

  try {
    // The same loader the page used, so a cell's audit trail is computed on
    // exactly the inputs that produced the number displayed in it — including
    // the split history behind any share-denominated figure.
    const { financials, prices } = await loadCompany(ticker);
    const quarterly = period.startsWith("Q:");
    const bareKey = quarterly ? period.slice(2) : period;
    const periods = quarterly ? financials.quarterly : financials.annual;
    const index = periods.findIndex((p) => p.key === bareKey);
    if (index === -1) {
      return NextResponse.json({ error: "unknown period" }, { status: 404 });
    }
    const resolved = periods[index];

    // A calculated metric: return the formula and every input's provenance.
    if (metricKey) {
      const metric = METRIC_BY_KEY.get(metricKey);
      if (!metric) return NextResponse.json({ error: "unknown metric" }, { status: 404 });

      return NextResponse.json({
        lineage: buildMetricLineage(
          metric,
          financials.facts,
          resolved,
          index > 0 ? periods[index - 1] : null,
          shareBasisOf(financials, prices?.splits ?? null),
          { quarterly, cik: financials.profile.cik },
        ),
      });
    }

    // A reported line item: return the fact's own record.
    if (lineItem) {
      const concept = CONCEPT_BY_KEY.get(lineItem);
      const fact = financials.facts[lineItem]?.[period];
      return NextResponse.json({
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
    }

    return NextResponse.json({ error: "item or metric is required" }, { status: 400 });
  } catch (error) {
    console.error("Provenance lookup failed:", error);
    return NextResponse.json({ error: "lookup_failed" }, { status: 502 });
  }
}
