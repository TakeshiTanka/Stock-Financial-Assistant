/**
 * Route payload benchmark.
 *
 * Measures what the browser actually downloads for a route, which the
 * server-side timings in `bench.ts` cannot see:
 *
 *   html        total bytes of the server response
 *   flight      the RSC payload embedded in it (self.__next_f pushes) — this is
 *               the serialized component tree, and every prop of every client
 *               component is in here
 *   clientRefs  distinct client-component module references in that payload,
 *               one per mounted client component instance
 *   routeJs     JavaScript the route pulls in beyond the shared framework chunks
 *
 * Run against a production server (`npm run build && npm run start`); dev-mode
 * numbers include HMR machinery and are not comparable.
 *
 *   npx tsx scripts/bench-payload.ts [baseUrl]
 */

const BASE = process.argv[2] ?? "http://localhost:3000";
const TICKERS = ["AAPL", "MSFT", "AMZN", "ANET", "AAOI", "ETS", "COST"];
const ROUTES = ["", "/financials", "/ratios", "/capital", "/valuation", "/charts", "/filings"];

const kb = (bytes: number) => (bytes / 1024).toFixed(1);

/** Extract the RSC flight payload embedded in the HTML shell. */
function flightPayload(html: string): string {
  const chunks: string[] = [];
  // Next serializes the tree as a series of self.__next_f.push([1,"..."]) calls.
  const re = /self\.__next_f\.push\(\[1,\s*"((?:[^"\\]|\\.)*)"\]\)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) chunks.push(match[1]);
  return chunks.join("");
}

/** Script URLs the document loads, excluding cross-route shared chunks. */
function scriptUrls(html: string): string[] {
  const urls = new Set<string>();
  const re = /<script[^>]+src="([^"]+)"/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) urls.add(match[1]);
  return [...urls];
}

async function measure(url: string) {
  const res = await fetch(url, { headers: { "user-agent": "bench" } });
  const html = await res.text();
  const flight = flightPayload(html);

  // Each mounted client component appears as a module reference in the flight
  // payload; counting them shows how many separate hydration roots a page has.
  const clientRefs = (flight.match(/\$L?\d+|\\"\$\d+\\"/g) ?? []).length;
  const moduleRefs = new Set(flight.match(/\[\s*\\"\$?\d+\\",\s*\\"[^"]*?\\"/g) ?? []).size;

  let routeJs = 0;
  await Promise.all(
    scriptUrls(html).map(async (src) => {
      const abs = src.startsWith("http") ? src : `${BASE}${src}`;
      try {
        const r = await fetch(abs);
        routeJs += (await r.arrayBuffer()).byteLength;
      } catch {
        /* a missing chunk is a build artifact issue, not a measurement */
      }
    }),
  );

  return {
    status: res.status,
    html: html.length,
    flight: flight.length,
    clientRefs,
    moduleRefs,
    routeJs,
  };
}

async function main() {
  const only = process.env.BENCH_TICKER ? [process.env.BENCH_TICKER] : TICKERS;

  console.log(`\nPayload benchmark against ${BASE}`);
  console.log("(flight = serialized RSC tree; the props of every client component live here)\n");
  console.log(
    "ticker  route          status      html KB    flight KB   clientRefs   route JS KB",
  );
  console.log("-".repeat(84));

  const totals: Record<string, { flight: number; html: number; n: number }> = {};

  for (const ticker of only) {
    for (const route of ROUTES) {
      const url = `${BASE}/company/${ticker}${route}`;
      try {
        const m = await measure(url);
        const label = route === "" ? "/overview" : route;
        totals[label] ??= { flight: 0, html: 0, n: 0 };
        totals[label].flight += m.flight;
        totals[label].html += m.html;
        totals[label].n += 1;

        console.log(
          `${ticker.padEnd(8)}${label.padEnd(15)}${String(m.status).padEnd(9)}` +
            `${kb(m.html).padStart(9)}${kb(m.flight).padStart(13)}` +
            `${String(m.clientRefs).padStart(13)}${kb(m.routeJs).padStart(14)}`,
        );
      } catch (err) {
        console.log(`${ticker.padEnd(8)}${route.padEnd(15)}ERROR ${(err as Error).message}`);
      }
    }
  }

  console.log("\nMean per route across companies:");
  console.log("route            html KB   flight KB");
  console.log("-".repeat(40));
  for (const [route, t] of Object.entries(totals)) {
    console.log(
      `${route.padEnd(17)}${kb(t.html / t.n).padStart(8)}${kb(t.flight / t.n).padStart(12)}`,
    );
  }
  console.log("");
}

main();
