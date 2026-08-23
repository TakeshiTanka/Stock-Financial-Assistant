import type {
  FactDerivation,
  FactDerivationInput,
  FactTable,
  FactValue,
  LineItemKey,
  Period,
} from "@/lib/types";
import { CONCEPTS, type ConceptDef } from "./concepts";
import { classifyFact, fiscalCalendar } from "./period";

/** One raw XBRL fact as returned by SEC's companyfacts endpoint. */
export interface RawFact {
  start?: string;
  end: string;
  val: number;
  accn?: string;
  fy?: number;
  fp?: string;
  form?: string;
  filed?: string;
  frame?: string;
}

export interface CompanyFacts {
  cik: number;
  entityName: string;
  facts: Record<string, Record<string, { label?: string; units: Record<string, RawFact[]> }>>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function toTime(iso: string): number {
  // SEC dates are plain yyyy-mm-dd; parse as UTC so local timezone can't shift
  // a period end across a day boundary and break the matching windows.
  return Date.parse(`${iso}T00:00:00Z`);
}

function daysBetween(a: string, b: string): number {
  return Math.abs(toTime(b) - toTime(a)) / DAY_MS;
}

function durationDays(fact: RawFact): number | null {
  if (!fact.start || !fact.end) return null;
  return (toTime(fact.end) - toTime(fact.start)) / DAY_MS;
}

/** Collect every fact across a concept's candidate tags, tagged with its source. */
function gatherFacts(
  companyFacts: CompanyFacts,
  concept: ConceptDef,
): Array<RawFact & { _tag: string }> {
  const taxonomy = companyFacts.facts?.[concept.taxonomy];
  if (!taxonomy) return [];

  return gatherByTag(companyFacts, concept).flatMap((group) => group.facts);
}

/**
 * Collect a concept's facts grouped by tag, preserving the concept's tag order.
 *
 * Order matters because the candidate list is a preference ranking, not a set.
 * Wells Fargo files both `RevenuesNetOfInterestExpense` and
 * `InterestAndDividendIncomeOperating`; the first is the bank analogue of
 * revenue, the second is gross interest income and roughly twice as large.
 * Flattening the tags together and choosing by filing date would pick between
 * them essentially at random, so callers walk the groups in order and stop at
 * the first tag that covers the period.
 */
function gatherByTag(
  companyFacts: CompanyFacts,
  concept: ConceptDef,
): Array<{ tag: string; facts: Array<RawFact & { _tag: string }> }> {
  const taxonomy = companyFacts.facts?.[concept.taxonomy];
  if (!taxonomy) return [];

  const groups: Array<{ tag: string; facts: Array<RawFact & { _tag: string }> }> = [];
  for (const tag of concept.tags) {
    const entry = taxonomy[tag];
    if (!entry?.units) continue;
    // Pick the unit matching the concept; USD for most things, shares for counts.
    const preferred = concept.unit ?? "USD";
    const units = entry.units[preferred] ?? entry.units.USD ?? Object.values(entry.units)[0];
    if (!units) continue;

    const facts: Array<RawFact & { _tag: string }> = [];
    for (const fact of units) {
      if (typeof fact.val !== "number" || !fact.end) continue;
      facts.push({ ...fact, _tag: tag });
    }
    if (facts.length) groups.push({ tag, facts });
  }
  return groups;
}

/**
 * Apply an alignment function to each tag group in preference order and return
 * the first non-null result, so a lower-priority tag is only consulted for
 * periods the preferred tag doesn't cover.
 */
function firstByPriority<T>(
  groups: Array<{ tag: string; facts: Array<RawFact & { _tag: string }> }>,
  align: (facts: Array<RawFact & { _tag: string }>) => T | null,
): T | null {
  for (const group of groups) {
    const match = align(group.facts);
    if (match !== null) return match;
  }
  return null;
}

/**
 * Reduce a set of candidate period-end dates to one per fiscal period.
 *
 * Fiscal year ends drift by a few days for filers on a 52/53-week calendar, and
 * the same period end shows up in many filings, so we greedily keep the most
 * recent date and reject anything closer than `minGapDays` to a date already kept.
 */
function clusterPeriodEnds(dates: string[], minGapDays: number): string[] {
  const unique = Array.from(new Set(dates)).sort((a, b) => toTime(b) - toTime(a));
  const kept: string[] = [];
  for (const date of unique) {
    if (kept.every((k) => daysBetween(k, date) >= minGapDays)) kept.push(date);
  }
  return kept.sort((a, b) => toTime(a) - toTime(b));
}

function calendarYearOf(end: string): number {
  return new Date(toTime(end)).getUTCFullYear();
}

/**
 * Map each accession number to the latest period end it reports.
 *
 * A filing's `fy`/`fp` fields describe the filing itself, and every comparative
 * period inside it carries those same values — Rivian's first 10-K stamps
 * fy=2021 on its 2019 and 2020 columns too. The period a filing is *about* is
 * the latest one it contains, so this identifies which fact in each accession
 * may legitimately donate its fiscal-year designation.
 */
function primaryEndByAccession(facts: Array<RawFact>): Map<string, string> {
  const primary = new Map<string, string>();
  for (const fact of facts) {
    if (!fact.accn) continue;
    const current = primary.get(fact.accn);
    if (!current || toTime(fact.end) > toTime(current)) primary.set(fact.accn, fact.end);
  }
  return primary;
}

/**
 * Determine the fiscal year label a company uses for a period.
 *
 * Companies with year-ends near the calendar boundary disagree about naming:
 * NVIDIA calls the year ending January 2024 "fiscal 2024", while Target calls
 * the year ending February 2024 "fiscal 2023". No date-based rule captures both,
 * so we adopt the filer's own designation — but only from the filing that period
 * is the subject of, never from a later filing carrying it as a comparative.
 */
function fiscalYearLabel(
  candidates: Array<RawFact>,
  end: string,
  primaryEnds: Map<string, string>,
): number {
  const primary = candidates
    .filter(
      (f) =>
        daysBetween(f.end, end) <= 20 &&
        f.fp === "FY" &&
        f.form?.startsWith("10-K") &&
        f.fy !== undefined &&
        f.accn !== undefined &&
        // Only the filing whose own reporting period this is.
        daysBetween(primaryEnds.get(f.accn) ?? "", f.end) <= 20,
    )
    .sort((a, b) => (a.filed ?? "").localeCompare(b.filed ?? ""))[0];
  return primary?.fy ?? calendarYearOf(end);
}

/** Read the filer's own quarter designation, falling back to position in the year. */
function quarterLabel(
  candidates: Array<RawFact>,
  end: string,
  primaryEnds: Map<string, string>,
): { fy: number; fp: string } | null {
  const primary = candidates
    .filter(
      (f) =>
        daysBetween(f.end, end) <= 20 &&
        f.form?.startsWith("10-Q") &&
        f.fp?.startsWith("Q") &&
        f.fy !== undefined &&
        f.accn !== undefined &&
        daysBetween(primaryEnds.get(f.accn) ?? "", f.end) <= 20,
    )
    .sort((a, b) => (a.filed ?? "").localeCompare(b.filed ?? ""))[0];
  if (!primary) return null;
  return { fy: primary.fy!, fp: primary.fp! };
}

/**
 * Build the list of annual periods a company reports.
 *
 * Period ends are discovered from the facts themselves rather than from the
 * `fy`/`fp` fields, which describe the *filing* a fact appeared in rather than
 * the period it covers — a FY2024 10-K carries FY2022 and FY2023 comparatives
 * all stamped fy=2024. Reading the actual start/end dates means a handful of
 * filings yields a full decade of history.
 */
function driverFacts(companyFacts: CompanyFacts, keys: LineItemKey[]) {
  const out: Array<RawFact & { _tag: string; _kind: "duration" | "instant" }> = [];
  for (const key of keys) {
    const concept = CONCEPTS.find((c) => c.key === key);
    if (!concept) continue;
    for (const fact of gatherFacts(companyFacts, concept)) {
      out.push({ ...fact, _kind: concept.kind });
    }
  }
  return out;
}

function discoverAnnualPeriods(companyFacts: CompanyFacts, limit: number): Period[] {
  const all = driverFacts(companyFacts, ["revenue", "netIncome", "operatingCashFlow", "totalAssets"]);
  const candidates: string[] = [];

  for (const fact of all) {
    if (fact._kind === "instant") {
      if (fact.form?.startsWith("10-K")) candidates.push(fact.end);
      continue;
    }
    // Duration alone cannot identify a fiscal year. Amazon reports
    // trailing-twelve-month operating cash flow inside its 10-Qs, and those
    // 364-day facts end on quarter dates roughly 183 days from the real year
    // end — just outside the clustering gap, so both survived and the annual
    // series alternated between real years and rolling windows. Only a
    // twelve-month span on an annual filing establishes a fiscal year.
    if (classifyFact(fact).periodType === "annual") candidates.push(fact.end);
  }

  const ends = clusterPeriodEnds(candidates, 180).slice(-limit);
  const primaryEnds = primaryEndByAccession(all);

  // A label collision used to be resolved by incrementing until free, which
  // silently invented future fiscal years: five spurious periods drifted
  // Amazon's 2025 year end to "FY2030" and a rolling window to "FY2031". A
  // collision now means two periods claim the same year, which is a defect in
  // period discovery rather than something to paper over, so the later end date
  // keeps the label and the earlier is dropped.
  const used = new Map<number, string>();
  const periods: Period[] = [];

  for (const end of ends) {
    const fy = fiscalYearLabel(all, end, primaryEnds);
    const existing = used.get(fy);
    if (existing !== undefined) {
      // Keep whichever end date is later; an earlier duplicate is a
      // misidentified period, not an additional fiscal year.
      const keepNew = toTime(end) > toTime(existing);
      if (!keepNew) continue;
      const index = periods.findIndex((p) => p.fiscalYear === fy);
      if (index >= 0) periods.splice(index, 1);
    }
    used.set(fy, end);
    periods.push({ key: String(fy), fiscalYear: fy, fiscalPeriod: "FY", end });
  }

  return periods.sort((a, b) => toTime(a.end) - toTime(b.end));
}

/**
 * Quarterly periods, including Q4.
 *
 * Q1–Q3 come from 10-Q filings. There is no fourth 10-Q, so the fourth quarter
 * is added from each fiscal year end and its figures are backed out of the
 * annual totals later.
 */
function discoverQuarterlyPeriods(
  companyFacts: CompanyFacts,
  annual: Period[],
  limit: number,
): Period[] {
  const all = driverFacts(companyFacts, ["revenue", "netIncome"]);
  const candidates: string[] = [];

  for (const fact of all) {
    const dur = durationDays(fact);
    if (dur !== null && dur >= 80 && dur <= 100) candidates.push(fact.end);
  }

  const primaryEnds = primaryEndByAccession(all);
  const interim = clusterPeriodEnds(candidates, 45).map((end) => {
    const label = quarterLabel(all, end, primaryEnds);
    if (label) {
      return { key: `${label.fy}-${label.fp}`, fiscalYear: label.fy, fiscalPeriod: label.fp, end };
    }
    // No usable 10-Q designation: place the quarter by which fiscal year's
    // window it falls in, so it still groups with the right annual period.
    const owner = annual.find(
      (p) => toTime(end) <= toTime(p.end) && toTime(end) > toTime(p.end) - 370 * DAY_MS,
    );
    const fy = owner?.fiscalYear ?? calendarYearOf(end);
    const position = owner
      ? Math.min(4, Math.max(1, Math.round((toTime(end) - (toTime(owner.end) - 365 * DAY_MS)) / (91 * DAY_MS))))
      : 4;
    return { key: `${fy}-Q${position}`, fiscalYear: fy, fiscalPeriod: `Q${position}`, end };
  });

  const yearEnds: Period[] = annual.map((p) => ({
    key: `${p.fiscalYear}-Q4`,
    fiscalYear: p.fiscalYear,
    fiscalPeriod: "Q4",
    end: p.end,
  }));

  const merged = [...interim, ...yearEnds]
    .filter((p, i, arr) => arr.findIndex((o) => o.key === p.key) === i)
    .sort((a, b) => toTime(a.end) - toTime(b.end));

  return merged.slice(-limit);
}

/**
 * Choose the fact to represent a period.
 *
 * We take the *earliest-filed* match, which is the figure as originally reported
 * rather than any later restatement — the platform shows as-reported numbers, and
 * the accession number is carried through so any figure can be traced to a filing.
 */
function pickAsReported<T extends RawFact>(matches: T[]): T | null {
  if (!matches.length) return null;
  return matches.reduce((best, f) =>
    !best.filed || (f.filed && f.filed < best.filed) ? f : best,
  );
}

function alignDuration(
  facts: Array<RawFact & { _tag: string }>,
  period: Period,
  {
    minDays,
    maxDays,
    tolerance,
    require,
  }: {
    minDays: number;
    maxDays: number;
    tolerance: number;
    /** Only accept facts the classifier assigns one of these period types. */
    require?: Array<ReturnType<typeof classifyFact>["periodType"]>;
  },
) {
  const matches = facts.filter((f) => {
    const dur = durationDays(f);
    if (dur === null || dur < minDays || dur > maxDays) return false;
    if (daysBetween(f.end, period.end) > tolerance) return false;
    // A rolling twelve-month window ending on the fiscal year end is not the
    // fiscal year; without this an interim TTM fact could outrank the 10-K.
    if (require && !require.includes(classifyFact(f).periodType)) return false;
    return true;
  });
  return pickAsReported(matches);
}

function alignInstant(
  facts: Array<RawFact & { _tag: string }>,
  period: Period,
  tolerance: number,
) {
  const matches = facts.filter((f) => !f.start && daysBetween(f.end, period.end) <= tolerance);
  // Balance-sheet instants also appear as the *prior year* comparative in the
  // next filing; earliest-filed still gives the original report of that date.
  return pickAsReported(matches.length ? matches : facts.filter((f) => daysBetween(f.end, period.end) <= tolerance));
}

/**
 * Recover a discrete quarter from year-to-date cash flow figures.
 *
 * Filers report cash flow cumulatively from the fiscal year start in each 10-Q,
 * so Q2's filed figure is really H1. Subtracting the previous quarter's YTD value
 * gives the standalone quarter; Q4 comes from the annual total minus Q3 YTD.
 */
interface QuarterlyAlignment {
  fact: RawFact & { _tag: string };
  value: number;
  start?: string;
  end?: string;
  derived: boolean;
  derivation?: {
    method: FactDerivation["method"];
    formula: string;
    inputs: Array<{
      label: string;
      period: string;
      fact: RawFact & { _tag: string };
    }>;
  };
}

function alignQuarterlyAdditive(
  facts: Array<RawFact & { _tag: string }>,
  period: Period,
  quarterlyPeriods: Period[],
  fiscalYearStartFor: (end: string) => string | null,
): QuarterlyAlignment | null {
  const ytdAt = (target: Period) => {
    // Only genuine year-to-date spans qualify. Taking the longest span ending
    // on the date would pick a trailing-twelve-month fact where a filer reports
    // one, and differencing two rolling windows produces a figure that
    // corresponds to no reporting period at all.
    const matches = facts.filter((f) => {
      if (daysBetween(f.end, target.end) > 20) return false;
      const type = classifyFact(f, { fiscalYearStartFor }).periodType;
      return type === "ytd" || type === "quarter";
    });
    if (!matches.length) return null;
    const longestDuration = Math.max(...matches.map((fact) => durationDays(fact) ?? 0));
    return pickAsReported(
      matches.filter((fact) => (durationDays(fact) ?? 0) === longestDuration),
    );
  };

  // A discrete ~90-day fact, if the filer happened to provide one.
  const discrete = alignDuration(facts, period, {
    minDays: 80,
    maxDays: 100,
    tolerance: 20,
    require: ["quarter"],
  });
  if (discrete) {
    return {
      fact: discrete,
      value: discrete.val,
      start: discrete.start,
      end: discrete.end,
      derived: false,
    };
  }

  // A fourth quarter is never inferred from calendar dates. It belongs to the
  // filer's fiscal year and is reconstructed only from same-tag contexts with
  // an identical fiscal-year start: FY less the filed nine-month YTD amount.
  if (period.fiscalPeriod === "Q4") {
    const annual = alignDuration(facts, period, {
      minDays: 340,
      maxDays: 380,
      tolerance: 20,
      require: ["annual"],
    });
    const q3 = quarterlyPeriods.find(
      (candidate) =>
        candidate.fiscalYear === period.fiscalYear && candidate.fiscalPeriod === "Q3",
    );
    const nineMonths = q3 ? ytdAt(q3) : null;
    if (!annual || !q3 || !nineMonths || !annual.start || annual.start !== nineMonths.start) {
      return null;
    }
    const start = new Date(`${q3.end}T00:00:00Z`);
    start.setUTCDate(start.getUTCDate() + 1);
    return {
      fact: annual,
      value: annual.val - nineMonths.val,
      start: start.toISOString().slice(0, 10),
      end: annual.end,
      derived: true,
      derivation: {
        method: "fiscalYearLessYtd",
        formula: "Full fiscal year - nine months YTD",
        inputs: [
          { label: "Full fiscal year", period: `FY${period.fiscalYear}`, fact: annual },
          { label: "Nine months YTD", period: `${period.fiscalYear}-Q3 YTD`, fact: nineMonths },
        ],
      },
    };
  }

  const current = ytdAt(period);
  if (!current) return null;

  const index = quarterlyPeriods.findIndex((p) => p.key === period.key);
  const previous = index > 0 ? quarterlyPeriods[index - 1] : null;
  // Q1 is already standalone: its YTD span is the quarter itself.
  if (!previous || previous.fiscalYear !== period.fiscalYear) {
    return {
      fact: current,
      value: current.val,
      start: current.start,
      end: current.end,
      derived: false,
    };
  }

  const prior = ytdAt(previous);
  if (!prior || !current.start || current.start !== prior.start) return null;
  const start = new Date(`${previous.end}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() + 1);
  return {
    fact: current,
    value: current.val - prior.val,
    start: start.toISOString().slice(0, 10),
    end: current.end,
    derived: true,
    derivation: {
      method: "ytdDifference",
      formula: `${period.fiscalPeriod} YTD - ${previous.fiscalPeriod} YTD`,
      inputs: [
        { label: `${period.fiscalPeriod} YTD`, period: `${period.key} YTD`, fact: current },
        { label: `${previous.fiscalPeriod} YTD`, period: `${previous.key} YTD`, fact: prior },
      ],
    },
  };
}

function serializeDerivation(
  alignment: QuarterlyAlignment,
  negate: boolean,
): FactDerivation | undefined {
  if (!alignment.derivation) return undefined;
  const inputs: FactDerivationInput[] = alignment.derivation.inputs.map(
    ({ label, period, fact }) => ({
      label,
      period,
      value: negate ? -fact.val : fact.val,
      tag: fact._tag,
      start: fact.start,
      end: fact.end,
      form: fact.form,
      filed: fact.filed,
      accession: fact.accn,
    }),
  );
  return { ...alignment.derivation, inputs };
}

export interface NormalizeResult {
  annual: Period[];
  quarterly: Period[];
  facts: FactTable;
}

export function normalizeCompanyFacts(
  companyFacts: CompanyFacts,
  { annualLimit = 12, quarterlyLimit = 20 } = {},
): NormalizeResult {
  const annual = discoverAnnualPeriods(companyFacts, annualLimit);
  // The fiscal calendar is derived from confirmed annual ends and tells a
  // year-to-date span from a rolling one of the same length.
  const fiscalYearStartFor = fiscalCalendar(annual.map((p) => p.end));
  const quarterly = discoverQuarterlyPeriods(companyFacts, annual, quarterlyLimit);
  const facts: FactTable = {};

  for (const concept of CONCEPTS) {
    const groups = gatherByTag(companyFacts, concept);
    if (!groups.length) continue;

    const series: Record<string, FactValue> = {};

    for (const period of annual) {
      const match = firstByPriority(groups, (raw) =>
        concept.kind === "instant"
          ? alignInstant(raw, period, 20)
          : alignDuration(raw, period, { minDays: 340, maxDays: 380, tolerance: 20, require: ["annual"] }),
      );
      if (!match) continue;
      series[period.key] = {
        value: concept.negate ? -match.val : match.val,
        tag: match._tag,
        start: match.start,
        end: match.end,
        form: match.form,
        filed: match.filed,
        accession: match.accn,
      };
    }

    for (const period of quarterly) {
      const key = `Q:${period.key}`;
      if (concept.kind === "instant") {
        const match = firstByPriority(groups, (raw) => alignInstant(raw, period, 20));
        if (match) {
          series[key] = {
            value: concept.negate ? -match.val : match.val,
            tag: match._tag,
            start: match.start,
            end: match.end,
            form: match.form,
            filed: match.filed,
            accession: match.accn,
          };
        }
        continue;
      }

      if (concept.cumulative || concept.quarterlyDerivation === "additive") {
        const result = firstByPriority(groups, (raw) =>
          alignQuarterlyAdditive(raw, period, quarterly, fiscalYearStartFor),
        );
        if (result) {
          series[key] = {
            value: concept.negate ? -result.value : result.value,
            tag: result.fact._tag,
            start: result.start,
            end: result.end,
            form: result.fact.form,
            filed: result.fact.filed,
            accession: result.fact.accn,
            derived: result.derived,
            derivation: serializeDerivation(result, Boolean(concept.negate)),
          };
        }
        continue;
      }

      const match = firstByPriority(groups, (raw) =>
        alignDuration(raw, period, { minDays: 80, maxDays: 100, tolerance: 20 }),
      );
      if (match) {
        series[key] = {
          value: concept.negate ? -match.val : match.val,
          tag: match._tag,
          start: match.start,
          end: match.end,
          form: match.form,
          filed: match.filed,
          accession: match.accn,
        };
      }
    }

    if (Object.keys(series).length) facts[concept.key] = series;
  }

  fillDerivedLineItems(facts, [...annual.map((p) => p.key), ...quarterly.map((p) => `Q:${p.key}`)]);
  return { annual, quarterly, facts };
}

/**
 * Fill subtotals that some filers omit from XBRL because their statement layout
 * implies them — most commonly gross profit, which many companies never tag.
 * Anything computed here is flagged `derived` so the UI can mark it.
 *
 * A subtotal is only ever computed when the filer tags it in *no* period. Filers
 * whose own subtotal follows a different definition would otherwise produce a
 * series that silently switches basis partway through: Costco tags gross profit
 * as net sales minus merchandise costs, excluding membership fees, so filling its
 * untagged years with revenue minus cost of revenue would put a $3B step in the
 * middle of the line. A gap is honest; a mixed-basis series is not.
 */
function fillDerivedLineItems(facts: FactTable, periodKeys: string[]) {
  const get = (key: LineItemKey, period: string) => facts[key]?.[period]?.value;
  const reportedByFiler = (key: LineItemKey) =>
    Object.values(facts[key] ?? {}).some((v) => !v.derived);

  const set = (key: LineItemKey, period: string, value: number, from: string) => {
    if (reportedByFiler(key)) return;
    if (!facts[key]) facts[key] = {};
    if (facts[key]![period]) return;
    facts[key]![period] = { value, tag: from, derived: true };
  };

  for (const period of periodKeys) {
    const revenue = get("revenue", period);
    const cost = get("costOfRevenue", period);
    if (revenue !== undefined && cost !== undefined) {
      set("grossProfit", period, revenue - cost, "revenue − costOfRevenue");
    }

    const gross = get("grossProfit", period);
    const opex = get("operatingExpenses", period);
    if (gross !== undefined && opex !== undefined && get("operatingIncome", period) === undefined) {
      set("operatingIncome", period, gross - opex, "grossProfit − operatingExpenses");
    }

    const pretax = get("pretaxIncome", period);
    const tax = get("incomeTaxExpense", period);
    if (pretax !== undefined && tax !== undefined) {
      set("netIncome", period, pretax - tax, "pretaxIncome − incomeTaxExpense");
    }

    const assets = get("totalAssets", period);
    const equity = get("totalEquity", period);
    if (assets !== undefined && equity !== undefined) {
      set("totalLiabilities", period, assets - equity, "totalAssets − totalEquity");
    }
  }
}
