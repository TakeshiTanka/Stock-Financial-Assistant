import { loadCompany } from "@/lib/company-data";
import { buildComparableCompanyFromData } from "@/lib/comps/company";
import {
  COMPS_LOAD_CONCURRENCY,
  MAX_COMPS_PEERS,
  type PeerLoadResponse,
} from "@/lib/comps/types";
import { normalizeCompsTicker } from "@/lib/comps/config";

export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  task: (item: T, index: number) => Promise<R>,
): Promise<Array<PromiseSettledResult<R>>> {
  const limit = Math.max(1, Math.floor(concurrency));
  const results = new Array<PromiseSettledResult<R>>(items.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      try {
        results[index] = { status: "fulfilled", value: await task(items[index], index) };
      } catch (reason) {
        results[index] = { status: "rejected", reason };
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

function errorMessage(reason: unknown): string {
  if (reason instanceof Error && reason.message) return reason.message;
  return "Peer data could not be loaded.";
}

export async function loadComparablePeers(tickers: readonly string[]): Promise<PeerLoadResponse> {
  const sanitized = [...new Set(tickers.map(normalizeCompsTicker).filter((ticker): ticker is string => ticker !== null))]
    .slice(0, MAX_COMPS_PEERS);
  const settled = await mapWithConcurrency(
    sanitized,
    COMPS_LOAD_CONCURRENCY,
    async (ticker) => buildComparableCompanyFromData(await loadCompany(ticker)),
  );

  return {
    peers: settled.flatMap((result) => result.status === "fulfilled" ? [result.value] : []),
    failures: settled.flatMap((result, index) => result.status === "rejected"
      ? [{ ticker: sanitized[index], reason: errorMessage(result.reason) }]
      : []),
    requested: sanitized.length,
    concurrency: COMPS_LOAD_CONCURRENCY,
  };
}
