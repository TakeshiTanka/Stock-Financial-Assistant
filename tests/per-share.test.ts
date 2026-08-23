/**
 * Per-share metrics on an adjusted share basis.
 *
 * `splits.test.ts` covers the adjustment arithmetic in isolation. These tests
 * cover the composition: that the metric layer actually reads shares through
 * it, that the raw facts underneath are untouched, and that a company which
 * never split is unaffected.
 *
 * Split events are supplied as test data rather than read from a provider, so
 * the same real fixture can stand in for a no-split, forward-split,
 * reverse-split or multi-split issuer and nothing in the engine depends on
 * which ticker it is looking at.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import type { SplitEvent } from "../lib/corporate-actions";
import {
  METRIC_BY_KEY,
  UNADJUSTED_BASIS,
  computeMetricSeries,
  shareBasisOf,
} from "../lib/metrics";
import { normalizeCompanyFacts, type CompanyFacts } from "../lib/sec/normalize";
import type { Financials } from "../lib/types";

const FIXTURE_DIR = path.join(process.cwd(), "tests", "fixtures");

function load(ticker: string): Financials {
  const raw = JSON.parse(
    fs.readFileSync(path.join(FIXTURE_DIR, `${ticker}.json`), "utf-8"),
  ) as CompanyFacts;
  const { annual, quarterly, facts } = normalizeCompanyFacts(raw);
  return {
    profile: { cik: "0000000000", ticker, name: ticker },
    annual,
    quarterly,
    facts,
    fetchedAt: "",
  };
}

const split = (date: string, numerator: number, denominator = 1): SplitEvent => ({
  date,
  numerator,
  denominator,
  factor: numerator / denominator,
  source: "test",
});

const series = (fin: Financials, key: string, splits: SplitEvent[] | null) =>
  computeMetricSeries(
    METRIC_BY_KEY.get(key)!,
    fin.facts,
    fin.annual.map((p) => p.key),
    splits === null ? UNADJUSTED_BASIS : shareBasisOf(fin, splits),
  );

/** A split dated just after the given period, so exactly that period and earlier adjust. */
function dayAfter(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

const PER_SHARE_METRICS = ["dilutedEps", "revenuePerShare", "fcfPerShare", "bookValuePerShare"];

describe("a company that never split is unaffected", () => {
  it("produces identical per-share series with an empty split history", () => {
    const fin = load("COST");
    for (const key of PER_SHARE_METRICS) {
      const withSplits = series(fin, key, []);
      const without = series(fin, key, null);
      assert.deepEqual(withSplits, without, `${key} changed for a company with no splits`);
    }
  });

  it("still produces usable values rather than nulls", () => {
    const values = series(load("COST"), "revenuePerShare", []);
    assert.ok(values.some((v) => v !== null && v > 0), "revenue per share should resolve");
  });
});

describe("a forward split restates earlier periods", () => {
  const fin = load("AAPL");
  // Apple's real 4-for-1 fell inside its FY2020, but the fixture is used here
  // only as a source of shape: the split is placed deliberately so that every
  // period except the last is on the old basis.
  const lastEnd = fin.annual.at(-1)!.end;
  const priorEnd = fin.annual.at(-2)!.end;
  const splits = [split(dayAfter(priorEnd), 4)];

  it("divides per-share figures by the split factor for pre-split periods", () => {
    for (const key of PER_SHARE_METRICS) {
      const adjusted = series(fin, key, splits);
      const raw = series(fin, key, []);

      // Every period up to and including the second-to-last predates the split.
      for (let i = 0; i < fin.annual.length - 1; i++) {
        if (raw[i] === null) continue;
        assert.ok(
          Math.abs(adjusted[i]! - raw[i]! / 4) < Math.abs(raw[i]!) * 1e-9,
          `${key} at index ${i}: expected ${raw[i]! / 4}, got ${adjusted[i]}`,
        );
      }
      // The final period is after the split and must be untouched.
      assert.equal(adjusted.at(-1), raw.at(-1), `${key} final period should not adjust`);
    }
  });

  it("leaves the raw facts exactly as filed", () => {
    const before = JSON.stringify(fin.facts.sharesDiluted);
    series(fin, "revenuePerShare", splits);
    series(fin, "shareCountChange", splits);
    assert.equal(JSON.stringify(fin.facts.sharesDiluted), before, "raw share facts were mutated");

    // And the fact table still reports the filing's own number.
    const latest = fin.facts.sharesDiluted?.[fin.annual.at(-1)!.key]?.value ?? null;
    assert.ok(latest !== null && latest > 0);
    assert.equal(lastEnd, fin.annual.at(-1)!.end);
  });

  it("rebases the prior year when a split falls between two periods", () => {
    // Year-over-year change is shares(n) ÷ shares(n-1) − 1. Only the earlier
    // year sits before the split, so its denominator is multiplied by four and
    // the growth ratio is divided by four:  (1 + adjusted) = (1 + raw) ÷ 4.
    //
    // This is the arithmetic that, run the other way on real filings, turned
    // NVIDIA's 0.5% buyback into a reported 894% issuance.
    const adjusted = series(fin, "shareCountChange", splits);
    const raw = series(fin, "shareCountChange", []);
    const crossing = fin.annual.length - 1;

    assert.ok(raw[crossing] !== null && adjusted[crossing] !== null);
    assert.ok(
      Math.abs((1 + adjusted[crossing]!) - (1 + raw[crossing]!) / 4) < 1e-9,
      `crossing: adjusted ${adjusted[crossing]}, raw ${raw[crossing]}`,
    );
  });
});

describe("a reverse split inverts the same way", () => {
  const fin = load("COST");
  const priorEnd = fin.annual.at(-2)!.end;
  const splits = [split(dayAfter(priorEnd), 1, 10)];

  it("multiplies per-share figures and divides the share count", () => {
    for (const key of PER_SHARE_METRICS) {
      const adjusted = series(fin, key, splits);
      const raw = series(fin, key, []);
      for (let i = 0; i < fin.annual.length - 1; i++) {
        if (raw[i] === null) continue;
        // Dividing by a factor of 0.1 multiplies by ten.
        assert.ok(
          Math.abs(adjusted[i]! - raw[i]! * 10) < Math.abs(raw[i]!) * 1e-8,
          `${key} at index ${i}: expected ${raw[i]! * 10}, got ${adjusted[i]}`,
        );
      }
    }
  });

  it("moves the share-count ratio the opposite way to a forward split", () => {
    // A 1-for-10 gives the earlier year a factor of 0.1, so its denominator
    // shrinks tenfold:  (1 + adjusted) = (1 + raw) × 10.
    const adjusted = series(fin, "shareCountChange", splits);
    const raw = series(fin, "shareCountChange", []);
    const crossing = fin.annual.length - 1;

    assert.ok(raw[crossing] !== null && adjusted[crossing] !== null);
    assert.ok(
      Math.abs((1 + adjusted[crossing]!) - (1 + raw[crossing]!) * 10) < 1e-8,
      `crossing: adjusted ${adjusted[crossing]}, raw ${raw[crossing]}`,
    );
  });
});

describe("multiple splits compound", () => {
  const fin = load("NVDA");
  const ends = fin.annual.map((p) => p.end);
  // Two splits, mirroring NVIDIA's actual 4-for-1 then 10-for-1.
  const splits = [split(dayAfter(ends.at(-3)!), 4), split(dayAfter(ends.at(-2)!), 10)];

  it("applies 40x to periods before both and 10x to periods between them", () => {
    const adjusted = series(fin, "revenuePerShare", splits);
    const raw = series(fin, "revenuePerShare", []);

    const beforeBoth = fin.annual.length - 3;
    const between = fin.annual.length - 2;
    const after = fin.annual.length - 1;

    assert.ok(Math.abs(adjusted[beforeBoth]! - raw[beforeBoth]! / 40) < 1e-6);
    assert.ok(Math.abs(adjusted[between]! - raw[between]! / 10) < 1e-6);
    assert.equal(adjusted[after], raw[after]);
  });

  it("keeps revenue itself untouched — only the denominator moves", () => {
    const period = fin.annual.at(-3)!.key;
    const revenue = fin.facts.revenue?.[period]?.value ?? null;
    assert.ok(revenue !== null);

    const shares = fin.facts.sharesDiluted?.[period]?.value ?? null;
    assert.ok(shares !== null);

    const adjusted = series(fin, "revenuePerShare", splits);
    const index = fin.annual.length - 3;
    // Revenue ÷ (reported shares × 40) — the numerator is a dollar amount and a
    // split cannot change it.
    assert.ok(Math.abs(adjusted[index]! - revenue / (shares * 40)) < 1e-9);
  });
});

describe("every share-consuming metric reads the adjusted basis", () => {
  const fin = load("AAPL");
  const priorEnd = fin.annual.at(-2)!.end;
  const splits = [split(dayAfter(priorEnd), 4)];

  it("changes exactly the metrics that divide by or compare shares", () => {
    const affected = new Set([
      "revenuePerShare",
      "fcfPerShare",
      "bookValuePerShare",
      "dilutedEps",
      "epsGrowth",
      "shareCountChange",
    ]);

    for (const metric of METRIC_BY_KEY.values()) {
      const adjusted = series(fin, metric.key, splits);
      const raw = series(fin, metric.key, []);
      const differs = adjusted.some((v, i) => {
        const r = raw[i];
        if (v === null || r === null) return v !== r;
        return Math.abs(v - r) > Math.abs(r) * 1e-9;
      });

      assert.equal(
        differs,
        affected.has(metric.key),
        `${metric.key}: ${differs ? "changed but should not" : "should have changed but did not"}`,
      );
    }
  });

  it("leaves dollar-denominated metrics alone", () => {
    // Margins, returns and net debt divide dollars by dollars. A split cannot
    // touch them, and a regression that adjusted the wrong thing would show up
    // here first.
    for (const key of ["grossMargin", "netMargin", "roe", "netDebt", "freeCashFlow"]) {
      assert.deepEqual(series(fin, key, splits), series(fin, key, []), `${key} must not adjust`);
    }
  });
});
