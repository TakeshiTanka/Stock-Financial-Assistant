import { normalizeCompsTicker } from "@/lib/comps/config";
import { MAX_COMPS_PEERS } from "@/lib/comps/types";
import type { WorkbookExportOptions } from "./workbook-model";

export interface ParsedWorkbookExportRequest {
  ticker: string;
  options: Pick<
    WorkbookExportOptions,
    "peers" | "includeQuarterly" | "includeHistoricalValuation" | "includeSources"
  >;
}

function optionalBoolean(params: URLSearchParams, key: string): boolean | undefined {
  const value = params.get(key);
  if (value === null) return undefined;
  if (value === "1" || value === "true") return true;
  if (value === "0" || value === "false") return false;
  throw new Error(`${key} must be true, false, 1, or 0.`);
}

export function parseWorkbookExportRequest(url: string, tickerInput: string): ParsedWorkbookExportRequest {
  const ticker = normalizeCompsTicker(tickerInput);
  if (!ticker) throw new Error("Ticker is invalid.");

  const params = new URL(url).searchParams;
  const requestedPeers = params.getAll("peer").flatMap((value) => value.split(","));
  if (requestedPeers.length > MAX_COMPS_PEERS) {
    throw new Error(`A maximum of ${MAX_COMPS_PEERS} peers is supported.`);
  }
  const peers: string[] = [];
  for (const value of requestedPeers) {
    const peer = normalizeCompsTicker(value);
    if (!peer) throw new Error("One or more peer ticker symbols are invalid.");
    if (peer !== ticker && !peers.includes(peer)) peers.push(peer);
  }

  return {
    ticker,
    options: {
      peers,
      includeQuarterly: optionalBoolean(params, "quarterly"),
      includeHistoricalValuation: optionalBoolean(params, "historical"),
      includeSources: optionalBoolean(params, "sources"),
    },
  };
}
