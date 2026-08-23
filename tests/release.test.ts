import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import nextConfig from "../next.config";
import { companySectionMetadata } from "../lib/metadata";
import { withNextDataCache } from "../lib/next-data-cache";
import { SecError, buildSecUserAgent, secFetchJson } from "../lib/sec/client";
import { SingleFlight } from "../lib/single-flight";

const ROOT = process.cwd();

test("single-flight deduplicates concurrent upstream work and clears afterward", async () => {
  const flight = new SingleFlight();
  let calls = 0;
  const task = async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return calls;
  };

  const [first, second] = await Promise.all([flight.run("AAPL", task), flight.run("AAPL", task)]);
  assert.equal(first, 1);
  assert.equal(second, 1);
  assert.equal(calls, 1);
  assert.equal(await flight.run("AAPL", task), 2);
});

test("standalone tools bypass only Next's missing cache context", async () => {
  let directCalls = 0;
  const value = await withNextDataCache(
    async () => {
      throw new Error("Invariant: incrementalCache missing in unstable_cache");
    },
    async () => {
      directCalls += 1;
      return "canonical";
    },
  );

  assert.equal(value, "canonical");
  assert.equal(directCalls, 1);
  await assert.rejects(
    withNextDataCache(
      async () => {
        throw new Error("upstream failure");
      },
      async () => "should not run",
    ),
    /upstream failure/,
  );
});

test("production SEC identity cannot fall back to a placeholder", () => {
  assert.throws(() => buildSecUserAgent(undefined, "production"), SecError);
  assert.match(buildSecUserAgent("research@example.org", "production"), /research@example\.org/);
});

test("malformed SEC JSON becomes a typed upstream error", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response("not json", { status: 200 });
  };
  try {
    await assert.rejects(
      secFetchJson("https://data.sec.gov/test"),
      (error: unknown) => error instanceof SecError && error.status === 502,
    );
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("transient malformed SEC JSON is retried once through the request gate", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return calls === 1
      ? new Response("truncated", { status: 200 })
      : Response.json({ ok: true });
  };
  try {
    assert.deepEqual(await secFetchJson("https://data.sec.gov/test"), { ok: true });
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("SEC request timeouts become a typed gateway timeout", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    const error = new Error("request timed out");
    error.name = "TimeoutError";
    throw error;
  };
  try {
    await assert.rejects(
      secFetchJson("https://data.sec.gov/test"),
      (error: unknown) => error instanceof SecError && error.status === 504,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("public security headers and framework disclosure controls are configured", async () => {
  assert.equal(nextConfig.poweredByHeader, false);
  const rules = (await nextConfig.headers?.()) ?? [];
  const keys = new Set(rules.flatMap((rule) => rule.headers.map((header) => header.key)));
  for (const key of [
    "Content-Security-Policy",
    "X-Content-Type-Options",
    "X-Frame-Options",
    "Referrer-Policy",
    "Permissions-Policy",
  ]) {
    assert.ok(keys.has(key), `${key} is required`);
  }
});

test("company metadata names the ticker and research section", async () => {
  const metadata = await companySectionMetadata(Promise.resolve({ ticker: "aapl" }), "DCF Valuation");
  assert.equal(metadata.title, "AAPL - DCF Valuation");
});

test("public errors do not render raw exception messages", () => {
  const companySource = fs.readFileSync(
    path.join(ROOT, "app", "company", "[ticker]", "error.tsx"),
    "utf8",
  );
  const rootSource = fs.readFileSync(path.join(ROOT, "app", "error.tsx"), "utf8");
  for (const source of [companySource, rootSource]) {
    assert.doesNotMatch(source, /error\.message|View diagnostics|console\.error\([^\n]+, error\)/i);
  }
  assert.match(companySource, /Financial data is temporarily unavailable/);
});

test("release candidate excludes obsolete server code and local service dependencies", () => {
  assert.equal(fs.existsSync(path.join(ROOT, "_archive")), false);
  const activeRoots = ["app", "components", "lib"];
  for (const root of activeRoots) {
    const files = walk(path.join(ROOT, root));
    for (const file of files) {
      const source = fs.readFileSync(file, "utf8");
      assert.doesNotMatch(source, /localhost:\d+|C:\\Users\\/i, file);
    }
  }
});

test("payload budget validation fails closed when route measurements are incomplete", () => {
  const source = fs.readFileSync(path.join(ROOT, "scripts", "bench-payload.ts"), "utf8");
  assert.match(source, /measurements\.length === expectedMeasurements/);
  assert.match(source, /Incomplete benchmark:/);
  assert.match(source, /if \(CHECK_BUDGETS\) process\.exitCode = 1/);
});

function walk(directory: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walk(target));
    else if (/\.(?:ts|tsx|js|mjs)$/.test(entry.name)) files.push(target);
  }
  return files;
}
