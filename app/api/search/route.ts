import { NextResponse } from "next/server";
import { searchTickers } from "@/lib/sec/tickers";

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get("q") ?? "";
  if (query.trim().length < 1) return NextResponse.json({ results: [] });

  try {
    const results = await searchTickers(query, 10);
    return NextResponse.json({ results });
  } catch (error) {
    console.error("Ticker search failed:", error);
    return NextResponse.json({ results: [], error: "search_failed" }, { status: 502 });
  }
}
