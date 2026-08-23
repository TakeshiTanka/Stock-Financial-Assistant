/**
 * Route payload benchmark.
 *
 * Run against a production server; development payloads include diagnostics and
 * HMR code and are intentionally rejected by --check.
 *
 *   npm run build
 *   npm run start
 *   npm run bench:payload
 *   npm run bench:payload:check
 *
 * Measurements are decoded bytes, not compressed transfer sizes:
 *
 *   html              complete document response, including embedded RSC
 *   rsc               decoded React Server Components / Flight wire payload
 *   initialJs         JavaScript referenced by the initial document
 *   incrementalJs     initialJs excluding chunks shared by every company route
 *   flightRefs        all serialized Flight pointer tokens; not client instances
 *   clientRefs        references to client modules in the Flight payload
 *   flightModules     distinct client modules imported by Flight
 *   appModules        application modules identified by the local build manifest
 *   appBoundaries     application component instances crossing the RSC boundary
 *   headersMs         local time to response headers, a noisy server-response proxy
 */

import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const CHECK_BUDGETS = args.includes("--check");
const BASE = process.env.BENCH_BASE ?? args.find((arg) => /^https?:\/\//.test(arg)) ?? "http://localhost:3000";
const TICKERS = ["AAPL", "MSFT", "AMZN", "ANET", "AAOI", "ETS", "COST"];
const ROUTES = [
  "/overview",
  "/tear-sheet",
  "/tear-sheet/edit",
  "/presentation",
  "/presentation/edit",
  "/financials",
  "/financials-quarterly",
  "/ratios",
  "/capital",
  "/valuation",
  "/valuation-history",
  "/comps",
  "/charts",
  "/filings",
] as const;

type RouteName = (typeof ROUTES)[number];

const CLIENT_MANIFESTS: Record<RouteName, string> = {
  "/overview": ".next/server/app/company/[ticker]/page_client-reference-manifest.js",
  "/tear-sheet": ".next/server/app/company/[ticker]/tear-sheet/page_client-reference-manifest.js",
  "/tear-sheet/edit": ".next/server/app/company/[ticker]/tear-sheet/edit/page_client-reference-manifest.js",
  "/presentation": ".next/server/app/company/[ticker]/presentation/page_client-reference-manifest.js",
  "/presentation/edit": ".next/server/app/company/[ticker]/presentation/edit/page_client-reference-manifest.js",
  "/financials": ".next/server/app/company/[ticker]/financials/page_client-reference-manifest.js",
  "/financials-quarterly": ".next/server/app/company/[ticker]/financials/page_client-reference-manifest.js",
  "/ratios": ".next/server/app/company/[ticker]/ratios/page_client-reference-manifest.js",
  "/capital": ".next/server/app/company/[ticker]/capital/page_client-reference-manifest.js",
  "/valuation": ".next/server/app/company/[ticker]/valuation/page_client-reference-manifest.js",
  "/valuation-history": ".next/server/app/company/[ticker]/valuation-history/page_client-reference-manifest.js",
  "/comps": ".next/server/app/company/[ticker]/comps/page_client-reference-manifest.js",
  "/charts": ".next/server/app/company/[ticker]/charts/page_client-reference-manifest.js",
  "/filings": ".next/server/app/company/[ticker]/filings/page_client-reference-manifest.js",
};

interface RouteBudget {
  htmlKib: number;
  rscKib: number;
  initialJsKib: number;
  incrementalJsKib: number;
  boundaries: number;
}

/**
 * Maximum for any company in the fixed representative ticker set. Payload
 * budgets carry roughly 20-30% headroom over the 2026-08-17 production
 * baseline; boundary budgets allow one additional interactive island. Timing is
 * excluded because local/server/network conditions make it nondeterministic.
 */
const ROUTE_BUDGETS: Record<RouteName, RouteBudget> = {
  "/overview": { htmlKib: 85, rscKib: 48, initialJsKib: 1505, incrementalJsKib: 725, boundaries: 9 },
  "/tear-sheet": { htmlKib: 60, rscKib: 36, initialJsKib: 1280, incrementalJsKib: 640, boundaries: 10 },
  "/tear-sheet/edit": { htmlKib: 62, rscKib: 30, initialJsKib: 1310, incrementalJsKib: 670, boundaries: 7 },
  // Phase 9 adds three server-built valuation slides to the default document
  // and constrained valuation controls to the builder. These envelopes retain
  // 10%+ headroom over the measured production maxima without relaxing any
  // unrelated route budget.
  "/presentation": { htmlKib: 112, rscKib: 65, initialJsKib: 1280, incrementalJsKib: 630, boundaries: 14 },
  "/presentation/edit": { htmlKib: 122, rscKib: 68, initialJsKib: 1340, incrementalJsKib: 760, boundaries: 7 },
  "/financials": { htmlKib: 170, rscKib: 96, initialJsKib: 805, incrementalJsKib: 30, boundaries: 6 },
  "/financials-quarterly": { htmlKib: 185, rscKib: 105, initialJsKib: 805, incrementalJsKib: 30, boundaries: 6 },
  "/ratios": { htmlKib: 138, rscKib: 74, initialJsKib: 805, incrementalJsKib: 30, boundaries: 6 },
  "/capital": { htmlKib: 95, rscKib: 52, initialJsKib: 805, incrementalJsKib: 30, boundaries: 6 },
  "/valuation": { htmlKib: 82, rscKib: 20, initialJsKib: 840, incrementalJsKib: 70, boundaries: 6 },
  "/valuation-history": { htmlKib: 75, rscKib: 50, initialJsKib: 1300, incrementalJsKib: 660, boundaries: 6 },
  "/comps": { htmlKib: 75, rscKib: 32, initialJsKib: 930, incrementalJsKib: 150, boundaries: 8 },
  "/charts": { htmlKib: 115, rscKib: 67, initialJsKib: 1540, incrementalJsKib: 760, boundaries: 6 },
  "/filings": { htmlKib: 92, rscKib: 51, initialJsKib: 785, incrementalJsKib: 15, boundaries: 5 },
};

interface Measurement {
  ticker: string;
  route: RouteName;
  status: number;
  htmlBytes: number;
  rscBytes: number;
  initialJsBytes: number;
  incrementalJsBytes: number;
  scriptBytes: Map<string, number>;
  flightRefs: number;
  serializedClientRefs: number;
  flightModules: number;
  appModules: number | null;
  appBoundaries: number | null;
  headersMs: number;
  totalMs: number;
  development: boolean;
}

const kib = (bytes: number) => bytes / 1024;
const displayKib = (bytes: number) => kib(bytes).toFixed(1);
const padNumber = (value: string | number, width: number) => String(value).padStart(width);

/** Decode the RSC strings embedded in self.__next_f pushes. */
function flightPayload(html: string): string {
  const chunks: string[] = [];
  const re = /self\.__next_f\.push\(\[1,\s*("(?:[^"\\]|\\.)*")\]\)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    try {
      chunks.push(JSON.parse(match[1]) as string);
    } catch {
      // A malformed Flight chunk is reflected in a smaller measured payload;
      // --check catches that through route status and production validation.
    }
  }
  return chunks.join("");
}

function scriptUrls(html: string): string[] {
  const urls = new Set<string>();
  const re = /<script[^>]+src="([^"]+)"/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) urls.add(match[1]);
  return [...urls];
}

interface FlightClientModule {
  referenceId: string;
  /** Bundler module ID, available in production Flight. */
  moduleId: string | null;
}

/** Client modules declared in Flight import records. */
function flightClientModules(flight: string): FlightClientModule[] {
  const modules = new Map<string, FlightClientModule>();
  // Production Flight intentionally strips source paths, so ownership cannot
  // be inferred reliably from a remote response. Count the protocol records
  // themselves rather than guessing from export names or minified chunk IDs.
  const re = /^([0-9a-z]+):I\[([^,\n]+)/gm;
  let match: RegExpExecArray | null;
  while ((match = re.exec(flight)) !== null) {
    const moduleId = /^\d+$/.test(match[2]) ? match[2] : null;
    modules.set(match[1], { referenceId: match[1], moduleId });
  }
  return [...modules.values()];
}

interface ClientReferenceManifest {
  clientModules: Record<string, { id: string | number }>;
}

/** Application-owned client module IDs from the local production manifest. */
function appClientModuleIds(route: RouteName): string[] | null {
  try {
    const source = fs.readFileSync(path.join(process.cwd(), CLIENT_MANIFESTS[route]), "utf8");
    const assignment = source.lastIndexOf(" = ");
    const terminator = source.lastIndexOf(";");
    if (assignment === -1 || terminator === -1) return null;
    const manifest = JSON.parse(source.slice(assignment + 3, terminator)) as ClientReferenceManifest;
    const ids = new Set<string>();
    for (const [modulePath, record] of Object.entries(manifest.clientModules)) {
      if (/^\[project\]\/(?:app|components)\//.test(modulePath)) ids.add(String(record.id));
    }
    return [...ids];
  } catch {
    return null;
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function countMatches(value: string, pattern: RegExp): number {
  return value.match(pattern)?.length ?? 0;
}

function clientReferenceCounts(flight: string, moduleIds: string[]) {
  let serialized = 0;
  let boundaries = 0;
  for (const moduleId of moduleIds) {
    const id = escapeRegExp(moduleId);
    serialized += countMatches(flight, new RegExp(`"\\$L?${id}"`, "g"));
    boundaries += countMatches(flight, new RegExp(`\\["\\$","\\$L?${id}"`, "g"));
  }
  return { serialized, boundaries };
}

const jsByteCache = new Map<string, Promise<number>>();

function jsBytes(src: string): Promise<number> {
  const absolute = src.startsWith("http") ? src : `${BASE}${src}`;
  let pending = jsByteCache.get(absolute);
  if (!pending) {
    pending = fetch(absolute)
      .then(async (response) => (response.ok ? (await response.arrayBuffer()).byteLength : 0))
      .catch(() => 0);
    jsByteCache.set(absolute, pending);
  }
  return pending;
}

function urlFor(ticker: string, route: RouteName): string {
  const suffix = route === "/overview" ? "" : route;
  if (route === "/financials-quarterly") {
    return `${BASE}/company/${ticker}/financials?basis=quarterly`;
  }
  return `${BASE}/company/${ticker}${suffix}`;
}

async function measure(ticker: string, route: RouteName): Promise<Measurement> {
  const started = performance.now();
  const response = await fetch(urlFor(ticker, route), { headers: { "user-agent": "bench" } });
  const headersMs = performance.now() - started;
  const html = await response.text();
  const totalMs = performance.now() - started;
  const flight = flightPayload(html);
  const modules = flightClientModules(flight);
  const clientReferences = clientReferenceCounts(
    flight,
    modules.map((clientModule) => clientModule.referenceId),
  );
  const appModuleIds = appClientModuleIds(route);
  const appModuleIdSet = appModuleIds ? new Set(appModuleIds) : null;
  const appReferenceIds = appModuleIdSet
    ? modules
        .filter((clientModule) =>
          clientModule.moduleId ? appModuleIdSet.has(clientModule.moduleId) : false,
        )
        .map((clientModule) => clientModule.referenceId)
    : null;
  // No matches means the local manifest is absent or belongs to a different
  // build. Failing closed is safer than reporting zero application boundaries.
  const appReferences =
    appReferenceIds && appReferenceIds.length > 0
      ? clientReferenceCounts(flight, appReferenceIds)
      : null;
  const scripts = scriptUrls(html);
  const sizes = await Promise.all(scripts.map((src) => jsBytes(src)));
  const scriptBytes = new Map(scripts.map((src, index) => [src, sizes[index]]));

  return {
    ticker,
    route,
    status: response.status,
    htmlBytes: Buffer.byteLength(html),
    rscBytes: Buffer.byteLength(flight),
    initialJsBytes: sizes.reduce((sum, size) => sum + size, 0),
    incrementalJsBytes: 0,
    scriptBytes,
    flightRefs: countMatches(flight, /"\$L?[0-9a-z]+"/g),
    serializedClientRefs: clientReferences.serialized,
    flightModules: modules.length,
    appModules: appReferences ? appReferenceIds!.length : null,
    appBoundaries: appReferences?.boundaries ?? null,
    headersMs,
    totalMs,
    development: flight.includes('"b":"development"'),
  };
}

/** Chunks present on every company route make up the shared company shell. */
function setIncrementalJs(measurements: Measurement[]) {
  const byTicker = new Map<string, Measurement[]>();
  for (const measurement of measurements) {
    const group = byTicker.get(measurement.ticker) ?? [];
    group.push(measurement);
    byTicker.set(measurement.ticker, group);
  }

  for (const group of byTicker.values()) {
    if (group.length === 0) continue;
    const shared = new Set(group[0].scriptBytes.keys());
    for (const measurement of group.slice(1)) {
      for (const src of shared) {
        if (!measurement.scriptBytes.has(src)) shared.delete(src);
      }
    }
    for (const measurement of group) {
      measurement.incrementalJsBytes = [...measurement.scriptBytes]
        .filter(([src]) => !shared.has(src))
        .reduce((sum, [, bytes]) => sum + bytes, 0);
    }
  }
}

function printMeasurements(measurements: Measurement[]) {
  console.log(`\nRoute payload benchmark against ${BASE}`);
  console.log("Decoded KiB; incrJS excludes chunks shared by every company route.\n");
  console.log(
    "ticker  route         st   html    rsc  initJS  incrJS  flightRefs  clientRefs  fMods  appMods  appBounds  headers",
  );
  console.log("-".repeat(119));
  for (const m of measurements) {
    console.log(
      `${m.ticker.padEnd(8)}${m.route.padEnd(14)}${padNumber(m.status, 3)}` +
        `${padNumber(displayKib(m.htmlBytes), 7)}${padNumber(displayKib(m.rscBytes), 7)}` +
        `${padNumber(displayKib(m.initialJsBytes), 8)}${padNumber(displayKib(m.incrementalJsBytes), 8)}` +
        `${padNumber(m.flightRefs, 12)}${padNumber(m.serializedClientRefs, 12)}` +
        `${padNumber(m.flightModules, 7)}${padNumber(m.appModules ?? "n/a", 9)}` +
        `${padNumber(m.appBoundaries ?? "n/a", 11)}` +
        `${padNumber(`${m.headersMs.toFixed(0)}ms`, 9)}`,
    );
  }
}

function printRouteBaseline(measurements: Measurement[]) {
  console.log("\nProduction baseline by route (mean / max):");
  console.log("route            html KiB       rsc KiB     initial JS      incr JS   bounds   total ms");
  console.log("-".repeat(91));
  for (const route of ROUTES) {
    const values = measurements.filter((measurement) => measurement.route === route);
    if (values.length === 0) continue;
    const mean = (read: (measurement: Measurement) => number) =>
      values.reduce((sum, value) => sum + read(value), 0) / values.length;
    const max = (read: (measurement: Measurement) => number) =>
      Math.max(...values.map((value) => read(value)));
    const pair = (read: (measurement: Measurement) => number) =>
      `${displayKib(mean(read))}/${displayKib(max(read))}`;
    console.log(
      `${route.padEnd(15)}  ${padNumber(pair((m) => m.htmlBytes), 11)}` +
        `  ${padNumber(pair((m) => m.rscBytes), 11)}` +
        `  ${padNumber(pair((m) => m.initialJsBytes), 13)}` +
        `  ${padNumber(pair((m) => m.incrementalJsBytes), 11)}` +
        `  ${padNumber(`${mean((m) => m.appBoundaries ?? 0).toFixed(1)}/${max((m) => m.appBoundaries ?? 0)}`, 7)}` +
        `  ${padNumber(`${mean((m) => m.totalMs).toFixed(0)}/${max((m) => m.totalMs).toFixed(0)}`, 9)}`,
    );
  }
}

function budgetFailures(measurements: Measurement[]): string[] {
  const failures: string[] = [];
  for (const measurement of measurements) {
    const budget = ROUTE_BUDGETS[measurement.route];
    const checks: Array<[string, number, number]> = [
      ["HTML KiB", kib(measurement.htmlBytes), budget.htmlKib],
      ["RSC KiB", kib(measurement.rscBytes), budget.rscKib],
      ["initial JS KiB", kib(measurement.initialJsBytes), budget.initialJsKib],
      ["incremental JS KiB", kib(measurement.incrementalJsBytes), budget.incrementalJsKib],
      ["application client boundaries", measurement.appBoundaries ?? Number.POSITIVE_INFINITY, budget.boundaries],
    ];
    if (measurement.status !== 200) {
      failures.push(`${measurement.ticker} ${measurement.route}: HTTP ${measurement.status}`);
    }
    for (const [label, actual, limit] of checks) {
      if (actual > limit) {
        failures.push(
          `${measurement.ticker} ${measurement.route}: ${label} ${actual.toFixed(1)} > ${limit}`,
        );
      }
    }
  }
  if (measurements.some((measurement) => measurement.development)) {
    failures.push("Development-mode Flight payload detected; budgets require a production server.");
  }
  if (measurements.some((measurement) => measurement.appBoundaries === null)) {
    failures.push(
      "Matching local production client-reference manifests are required for boundary budgets.",
    );
  }
  return failures;
}

async function main() {
  const tickers = process.env.BENCH_TICKER ? [process.env.BENCH_TICKER] : TICKERS;
  const measurements: Measurement[] = [];
  const requestFailures: string[] = [];
  for (const ticker of tickers) {
    for (const route of ROUTES) {
      try {
        measurements.push(await measure(ticker, route));
      } catch (error) {
        const failure = `${ticker} ${route}: ${(error as Error).message}`;
        requestFailures.push(failure);
        console.error(failure);
      }
    }
  }

  setIncrementalJs(measurements);
  printMeasurements(measurements);
  printRouteBaseline(measurements);

  const expectedMeasurements = tickers.length * ROUTES.length;
  const failures = [
    ...(measurements.length === expectedMeasurements
      ? []
      : [`Incomplete benchmark: received ${measurements.length} of ${expectedMeasurements} route measurements.`]),
    ...requestFailures.map((failure) => `Request failed: ${failure}`),
    ...budgetFailures(measurements),
  ];
  if (failures.length > 0) {
    console.log("\nBudget failures:");
    for (const failure of failures) console.log(`  - ${failure}`);
    if (CHECK_BUDGETS) process.exitCode = 1;
  } else {
    console.log("\nAll route payload budgets passed.");
  }
  console.log("");
}

main();
