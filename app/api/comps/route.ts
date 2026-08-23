import { NextResponse } from "next/server";
import { loadComparablePeers } from "@/lib/comps/load";
import { MAX_COMPS_PEERS } from "@/lib/comps/types";
import { normalizeCompsTicker } from "@/lib/comps/config";

export async function GET(request: Request) {
  const requested = new URL(request.url).searchParams.get("tickers")?.split(",") ?? [];
  if (requested.length > MAX_COMPS_PEERS) {
    return NextResponse.json(
      { error: `A maximum of ${MAX_COMPS_PEERS} peers is supported.` },
      { status: 400 },
    );
  }
  const tickers = requested.map((ticker) => normalizeCompsTicker(ticker));
  if (tickers.some((ticker) => ticker === null)) {
    return NextResponse.json({ error: "One or more ticker symbols are invalid." }, { status: 400 });
  }
  return NextResponse.json(await loadComparablePeers(tickers as string[]));
}
