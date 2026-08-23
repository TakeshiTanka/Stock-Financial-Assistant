import { NextResponse } from "next/server";
import { searchTickers } from "@/lib/sec/tickers";

export const runtime = "nodejs";
export const maxDuration = 20;

export async function GET(request: Request) {
  const query = (new URL(request.url).searchParams.get("q") ?? "").trim();
  if (query.trim().length < 1) return NextResponse.json({ results: [] });
  if (query.length > 80) {
    return NextResponse.json({ results: [], error: "invalid_query" }, { status: 400 });
  }

  try {
    const results = await searchTickers(query, 10);
    const response = NextResponse.json({ results });
    response.headers.set("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800");
    return response;
  } catch (error) {
    console.error("Ticker search failed:", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ results: [], error: "search_failed" }, { status: 502 });
  }
}
