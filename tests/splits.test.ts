/**
 * Split-adjustment tests.
 *
 * The engine is pure and ticker-independent; these fixtures mirror real
 * corporate actions (Apple 4-for-1 2020, NVIDIA 4-for-1 2021 then 10-for-1
 * 2024) without the engine knowing anything about those issuers.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  adjustPerShare,
  adjustShareCount,
  cumulativeSplitFactor,
  describeAdjustment,
  splitsAfter,
  type SplitEvent,
} from "../lib/corporate-actions";

const split = (date: string, numerator: number, denominator = 1): SplitEvent => ({
  date,
  numerator,
  denominator,
  factor: numerator / denominator,
  source: "test",
});

const NONE: SplitEvent[] = [];
const APPLE = [split("2020-08-31", 4)];
const NVIDIA = [split("2021-07-20", 4), split("2024-06-10", 10)];
const REVERSE = [split("2023-05-01", 1, 10)];

describe("cumulative split factor", () => {
  it("is 1 when the company has never split", () => {
    assert.equal(cumulativeSplitFactor(NONE, "2019-12-31"), 1);
  });

  it("applies a single forward split to earlier periods", () => {
    assert.equal(cumulativeSplitFactor(APPLE, "2019-09-28"), 4);
  });

  it("ignores splits that already happened before the period", () => {
    // A figure reported after the split already reflects it.
    assert.equal(cumulativeSplitFactor(APPLE, "2021-09-25"), 1);
  });

  it("compounds multiple splits", () => {
    // Before both NVIDIA splits: 4 × 10.
    assert.equal(cumulativeSplitFactor(NVIDIA, "2020-01-26"), 40);
    // Between them: only the 10-for-1 remains ahead.
    assert.equal(cumulativeSplitFactor(NVIDIA, "2023-01-29"), 10);
    // After both.
    assert.equal(cumulativeSplitFactor(NVIDIA, "2025-01-26"), 1);
  });

  it("handles a reverse split with a factor below one", () => {
    assert.equal(cumulativeSplitFactor(REVERSE, "2022-12-31"), 0.1);
  });

  it("treats a split on the period end date as already reflected", () => {
    // The boundary is strict: only splits *after* the reporting date apply.
    assert.equal(cumulativeSplitFactor(APPLE, "2020-08-31"), 1);
  });

  it("works with a non-calendar fiscal year end", () => {
    // June year end, split the following January.
    const splits = [split("2024-01-15", 2)];
    assert.equal(cumulativeSplitFactor(splits, "2023-06-30"), 2);
    assert.equal(cumulativeSplitFactor(splits, "2024-06-30"), 1);
  });
});

describe("adjustment direction", () => {
  it("multiplies share counts for a forward split", () => {
    // 3.0B shares before a 4-for-1 is 12.0B on today's basis.
    const result = adjustShareCount(3_000_000_000, APPLE, "2019-09-28");
    assert.equal(result.reported, 3_000_000_000);
    assert.equal(result.adjusted, 12_000_000_000);
    assert.equal(result.factor, 4);
    assert.equal(result.status, "adjusted");
  });

  it("divides per-share figures for a forward split", () => {
    // $11.89 EPS before a 4-for-1 is $2.9725 on today's basis.
    const result = adjustPerShare(11.89, APPLE, "2019-09-28");
    assert.equal(result.reported, 11.89);
    assert.ok(Math.abs(result.adjusted! - 2.9725) < 1e-9);
    assert.equal(result.factor, 4);
  });

  it("inverts correctly for a reverse split", () => {
    // 1-for-10 reverse: fewer shares, larger per-share figures.
    const shares = adjustShareCount(1_000_000_000, REVERSE, "2022-12-31");
    assert.ok(Math.abs(shares.adjusted! - 100_000_000) < 1e-6);

    const eps = adjustPerShare(0.5, REVERSE, "2022-12-31");
    assert.ok(Math.abs(eps.adjusted! - 5) < 1e-9);
  });

  it("compounds across multiple splits in both directions", () => {
    const shares = adjustShareCount(2_500_000_000, NVIDIA, "2020-01-26");
    assert.equal(shares.adjusted, 100_000_000_000);

    const eps = adjustPerShare(4.0, NVIDIA, "2020-01-26");
    assert.ok(Math.abs(eps.adjusted! - 0.1) < 1e-9);
  });

  it("round-trips: adjusting shares up and per-share down preserves the product", () => {
    // Total earnings must not change with the share basis.
    const rawShares = 3_000_000_000;
    const rawEps = 11.89;
    const shares = adjustShareCount(rawShares, NVIDIA, "2020-01-26");
    const eps = adjustPerShare(rawEps, NVIDIA, "2020-01-26");

    assert.ok(
      Math.abs(shares.adjusted! * eps.adjusted! - rawShares * rawEps) < 1,
      "net income implied by shares × EPS must survive the adjustment",
    );
  });
});

describe("raw values are never mutated", () => {
  it("preserves the reported figure alongside the adjusted one", () => {
    const result = adjustPerShare(11.89, APPLE, "2019-09-28");
    assert.equal(result.reported, 11.89, "reported value must survive untouched");
    assert.notEqual(result.adjusted, result.reported);
  });

  it("leaves the input array unmodified", () => {
    const before = JSON.stringify(NVIDIA);
    adjustShareCount(1000, NVIDIA, "2020-01-01");
    assert.equal(JSON.stringify(NVIDIA), before);
  });

  it("returns null adjusted for a null reported value rather than zero", () => {
    const result = adjustPerShare(null, APPLE, "2019-09-28");
    assert.equal(result.reported, null);
    assert.equal(result.adjusted, null, "missing must not become zero");
  });
});

describe("status and provenance", () => {
  it("marks a period with no intervening split as unadjusted", () => {
    const result = adjustShareCount(1000, APPLE, "2023-09-30");
    assert.equal(result.status, "noAdjustment");
    assert.equal(result.factor, 1);
    assert.equal(result.adjusted, result.reported);
  });

  it("distinguishes unavailable split history from no splits", () => {
    // Null history is ignorance; an empty array is a positive finding.
    const unknown = adjustShareCount(1000, null, "2019-01-01");
    assert.equal(unknown.status, "unavailable");

    const none = adjustShareCount(1000, NONE, "2019-01-01");
    assert.equal(none.status, "noAdjustment");
  });

  it("names the splits that produced the factor", () => {
    const result = adjustPerShare(4.0, NVIDIA, "2020-01-26");
    assert.equal(result.splits.length, 2);
    // Newest first, so the description reads back chronologically sensibly.
    assert.equal(result.splits[0].date, "2024-06-10");

    const description = describeAdjustment(result);
    assert.ok(/10-for-1/.test(description));
    assert.ok(/4-for-1/.test(description));
    assert.ok(/factor 40/.test(description));
  });

  it("describes the unavailable and no-adjustment cases without claiming a restatement", () => {
    assert.ok(/unavailable/i.test(describeAdjustment(adjustShareCount(1, null, "2020-01-01"))));
    assert.ok(/No split/i.test(describeAdjustment(adjustShareCount(1, NONE, "2020-01-01"))));
  });

  it("lists only splits after the reporting date", () => {
    assert.equal(splitsAfter(NVIDIA, "2023-01-01").length, 1);
    assert.equal(splitsAfter(NVIDIA, "2019-01-01").length, 2);
    assert.equal(splitsAfter(NVIDIA, "2025-01-01").length, 0);
  });
});

describe("market prices are never re-adjusted", () => {
  it("the adjustment engine exposes no price entry point", async () => {
    // The provider already returns split-adjusted closes. Guarding this
    // structurally: there is deliberately no adjustPrice export, so a future
    // caller cannot double-adjust a series that is already correct.
    const engine = await import("../lib/corporate-actions");
    const exported = Object.keys(engine);
    assert.ok(!exported.some((name) => /price/i.test(name)), `unexpected price export: ${exported}`);
  });
});
