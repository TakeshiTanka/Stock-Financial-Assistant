import { NextResponse } from "next/server";
import { loadCompany } from "@/lib/company-data";
import { buildHistoricalValuationFromData } from "@/lib/historical-valuation/company";

export const revalidate = 3600;
export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const ticker = params.get("ticker");
  const date = params.get("date");
  if (
    !ticker ||
    !date ||
    !/^[A-Za-z0-9][A-Za-z0-9.-]{0,11}$/.test(ticker) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date)
  ) {
    return NextResponse.json({ error: "valid ticker and date are required" }, { status: 400 });
  }
  try {
    const data = buildHistoricalValuationFromData(await loadCompany(ticker));
    const observation = data.observations.find((point) => point.marketDate === date);
    if (!observation) return NextResponse.json({ error: "unknown observation" }, { status: 404 });
    const response = NextResponse.json({ observation });
    response.headers.set("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
    return response;
  } catch (error) {
    console.error("Historical valuation lookup failed:", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ error: "lookup_failed" }, { status: 502 });
  }
}
