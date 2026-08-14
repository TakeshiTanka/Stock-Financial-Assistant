/**
 * Reporting-period classification tests.
 *
 * The case that motivated this module: Amazon presents trailing-twelve-month
 * operating cash flow inside its 10-Qs. Those 364-day facts were admitted as
 * fiscal years, which inserted phantom annual periods ending mid-year, drifted
 * every fiscal-year label upward, and left the most recent "year" with no
 * revenue or share count at all.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { classifyFact, fiscalCalendar } from "../lib/sec/period";
import { normalizeCompanyFacts, type CompanyFacts } from "../lib/sec/normalize";

const FIXTURE_DIR = path.join(process.cwd(), "tests", "fixtures");
const load = (t: string) =>
  normalizeCompanyFacts(
    JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, `${t}.json`), "utf-8")) as CompanyFacts,
  );

describe("duration classification", () => {
  it("classifies a three-month quarter", () => {
    const p = classifyFact({ start: "2025-01-01", end: "2025-03-31", form: "10-Q", fp: "Q1" });
    assert.equal(p.periodType, "quarter");
    assert.equal(p.durationDays, 89);
  });

  it("classifies a six-month year-to-date span", () => {
    const calendar = fiscalCalendar(["2024-12-31"]);
    const p = classifyFact(
      { start: "2025-01-01", end: "2025-06-30", form: "10-Q", fp: "Q2" },
      { fiscalYearStartFor: calendar },
    );
    assert.equal(p.periodType, "ytd");
  });

  it("classifies a nine-month year-to-date span", () => {
    const calendar = fiscalCalendar(["2024-12-31"]);
    const p = classifyFact(
      { start: "2025-01-01", end: "2025-09-30", form: "10-Q", fp: "Q3" },
      { fiscalYearStartFor: calendar },
    );
    assert.equal(p.periodType, "ytd");
  });

  it("classifies a full fiscal year on a 10-K", () => {
    const p = classifyFact({ start: "2025-01-01", end: "2025-12-31", form: "10-K", fp: "FY" });
    assert.equal(p.periodType, "annual");
  });

  it("refuses to call a twelve-month span on a 10-Q a fiscal year", () => {
    // This is the exact Amazon fact shape that corrupted the annual series.
    const p = classifyFact({ start: "2025-07-01", end: "2026-06-30", form: "10-Q", fp: "Q2" });
    assert.equal(p.periodType, "trailingTwelveMonths");
    assert.notEqual(p.periodType, "annual");
  });

  it("accepts a 53-week fiscal year", () => {
    // 371 days — retailers on a 52/53-week calendar.
    const p = classifyFact({ start: "2023-01-29", end: "2024-02-03", form: "10-K", fp: "FY" });
    assert.equal(p.periodType, "annual");
    assert.ok((p.durationDays ?? 0) > 365);
  });

  it("accepts a non-calendar fiscal year", () => {
    const p = classifyFact({ start: "2024-07-01", end: "2025-06-30", form: "10-K", fp: "FY" });
    assert.equal(p.periodType, "annual");
  });

  it("treats an amended annual filing as annual", () => {
    const p = classifyFact({ start: "2025-01-01", end: "2025-12-31", form: "10-K/A", fp: "FY" });
    assert.equal(p.periodType, "annual");
  });

  it("classifies an instant fact with no duration", () => {
    const p = classifyFact({ end: "2025-12-31", form: "10-K", fp: "FY" });
    assert.equal(p.periodType, "instant");
    assert.equal(p.durationDays, undefined);
  });

  it("marks an unrecognized span as unknown rather than guessing", () => {
    const p = classifyFact({ start: "2025-01-01", end: "2025-02-14", form: "8-K" });
    assert.equal(p.periodType, "unknown");
  });

  it("distinguishes a rolling six-month span from year-to-date", () => {
    const calendar = fiscalCalendar(["2024-12-31"]);
    // Starts mid-year, so it is not cumulative from the fiscal year start.
    const p = classifyFact(
      { start: "2025-04-01", end: "2025-09-30", form: "10-Q", fp: "Q3" },
      { fiscalYearStartFor: calendar },
    );
    assert.notEqual(p.periodType, "ytd");
  });
});

describe("fiscal calendar", () => {
  it("derives the fiscal year start from confirmed annual ends", () => {
    const calendar = fiscalCalendar(["2023-12-31", "2024-12-31", "2025-12-31"]);
    assert.equal(calendar("2025-06-30"), "2025-01-01");
    assert.equal(calendar("2026-03-31"), "2026-01-01");
  });

  it("handles a June fiscal year end", () => {
    const calendar = fiscalCalendar(["2024-06-30", "2025-06-30"]);
    assert.equal(calendar("2025-12-31"), "2025-07-01");
  });

  it("returns null before the first known year end", () => {
    assert.equal(fiscalCalendar(["2025-12-31"])("2020-01-01"), null);
  });
});

describe("annual series integrity", () => {
  const tickers = ["AAPL", "NVDA", "TGT", "PLD", "JNJ", "WFC", "COST"];

  it("never places two annual periods inside the same twelve months", () => {
    for (const ticker of tickers) {
      const fin = load(ticker);
      for (let i = 1; i < fin.annual.length; i++) {
        const gap =
          (Date.parse(fin.annual[i].end) - Date.parse(fin.annual[i - 1].end)) / 86_400_000;
        assert.ok(
          gap > 300,
          `${ticker}: ${fin.annual[i - 1].end} and ${fin.annual[i].end} are ${Math.round(gap)} days apart`,
        );
      }
    }
  });

  it("keeps fiscal year labels consistent with their period ends", () => {
    // A label must never sit years away from the date it describes, which is
    // what "FY2031 ended Jun 30, 2026" looked like.
    for (const ticker of tickers) {
      const fin = load(ticker);
      for (const period of fin.annual) {
        const endYear = Number(period.end.slice(0, 4));
        assert.ok(
          Math.abs(period.fiscalYear - endYear) <= 1,
          `${ticker}: FY${period.fiscalYear} ends ${period.end}`,
        );
      }
    }
  });

  it("assigns every annual period a unique label", () => {
    for (const ticker of tickers) {
      const fin = load(ticker);
      const keys = fin.annual.map((p) => p.key);
      assert.equal(new Set(keys).size, keys.length, `${ticker} has duplicate labels`);
    }
  });

  it("keeps annual period ends aligned to one fiscal month", () => {
    // Every fiscal year for a given filer should end in the same month; a stray
    // month means a non-annual fact was admitted.
    for (const ticker of tickers) {
      const fin = load(ticker);
      const months = fin.annual.map((p) => Number(p.end.slice(5, 7)));
      const distinct = new Set(months.map((m) => Math.round(m)));
      // Allow two adjacent months for 52/53-week calendars that straddle a boundary.
      assert.ok(
        distinct.size <= 2,
        `${ticker} annual periods end in months: ${[...distinct].join(", ")}`,
      );
    }
  });

  it("resolves revenue for the most recent fiscal year", () => {
    // The Amazon failure surfaced as a missing revenue on the newest period,
    // because that period was not a fiscal year at all.
    for (const ticker of tickers) {
      const fin = load(ticker);
      const latest = fin.annual.at(-1)!;
      assert.ok(
        fin.facts.revenue?.[latest.key] !== undefined,
        `${ticker}: no revenue for latest annual period ${latest.key} (${latest.end})`,
      );
    }
  });
});
