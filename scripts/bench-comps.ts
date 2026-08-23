/**
 * Comparable-company loading benchmark.
 *
 * The first observation uses the process and disk-cache state supplied by the
 * caller; the repeat observation is warm. Set BENCH_PEER_COUNT to run one peer
 * count in a fresh process, and RESEARCH_CACHE_DIR to isolate a true cold disk
 * cache. External fetches separate loading cost from arithmetic.
 */
import { performance } from "node:perf_hooks";
import { loadCompany } from "../lib/company-data";
import { buildComparableCompanyFromData } from "../lib/comps/company";
import { loadComparablePeers } from "../lib/comps/load";

const TARGET = process.env.BENCH_TICKER ?? "AAPL";
const PEERS = ["MSFT", "AMZN", "ANET", "AAOI", "ETS", "JPM", "O", "COST", "NVDA", "GOOGL"];
const requestedCount = Number(process.env.BENCH_PEER_COUNT);
const SETS = [3, 5, 10].includes(requestedCount) ? [requestedCount] : [3, 5, 10];
const nativeFetch = globalThis.fetch;
let externalRequests = 0;

globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (/^https?:\/\//.test(url) && !/^https?:\/\/(?:localhost|127\.0\.0\.1)/.test(url)) {
    externalRequests += 1;
  }
  return nativeFetch(input, init);
};

async function measure(count: number, pass: "first" | "warm") {
  externalRequests = 0;
  const started = performance.now();
  const [target, peers] = await Promise.all([
    loadCompany(TARGET).then(buildComparableCompanyFromData),
    loadComparablePeers(PEERS.slice(0, count)),
  ]);
  return {
    pass,
    count,
    milliseconds: performance.now() - started,
    externalRequests,
    loaded: peers.peers.length,
    failed: peers.failures.length,
    target: target.ticker,
    concurrency: peers.concurrency,
  };
}

async function main() {
  const rows = [];
  for (const count of SETS) rows.push(await measure(count, "first"));
  for (const count of SETS) rows.push(await measure(count, "warm"));
  console.log(`\nComparable-company benchmark (${TARGET} target; caller-controlled disk cache)`);
  console.log("pass   peers  loaded  failed  concurrency  external  elapsed");
  console.log("-".repeat(66));
  for (const row of rows) {
    console.log(
      `${row.pass.padEnd(7)}${String(row.count).padStart(5)}${String(row.loaded).padStart(8)}` +
      `${String(row.failed).padStart(8)}${String(row.concurrency).padStart(13)}` +
      `${String(row.externalRequests).padStart(10)}${`${row.milliseconds.toFixed(0)}ms`.padStart(10)}`,
    );
  }
  console.log("");
}

void main();
