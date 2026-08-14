const { secFetch } = require("./secClient");

/** Fetch a single XBRL concept (e.g. us-gaap/Revenues or dei/EntityCommonStockSharesOutstanding). Returns null if the company doesn't file under that tag. */
async function fetchConcept(cik, taxonomy, tag) {
  const url = `https://data.sec.gov/api/xbrl/companyconcept/CIK${cik}/${taxonomy}/${tag}.json`;
  const res = await secFetch(url);
  if (res.status === 404) return null;
  if (!res.ok) return null;
  const json = await res.json();
  if (!json.units) return null;
  return json.units.USD || json.units.shares || json.units["USD/shares"] || null;
}

/**
 * Fetch every candidate tag and merge their facts together, rather than stopping at the first
 * match. Companies sometimes file annual (10-K) figures under one tag and quarterly (10-Q)
 * figures for the same line item under another — e.g. NVIDIA's 10-Ks use
 * RevenueFromContractWithCustomerExcludingAssessedTax but its 10-Qs don't. Picking only the
 * first available tag would silently drop all quarterly data in that case.
 */
async function fetchFirstAvailable(cik, taxonomy, tags) {
  const matchedTags = [];
  const allFacts = [];
  for (const tag of tags) {
    const facts = await fetchConcept(cik, taxonomy, tag);
    if (facts && facts.length) {
      matchedTags.push(tag);
      allFacts.push(...facts);
    }
  }
  if (!allFacts.length) return null;
  return { tag: matchedTags.join(" + "), facts: allFacts };
}

function daysBetween(startIso, endIso) {
  return (new Date(endIso).getTime() - new Date(startIso).getTime()) / (1000 * 60 * 60 * 24);
}

/** Collapse duration facts (income statement / cash flow) to one value per fiscal period, keyed by fy (annual) or fy-fp (quarterly). */
function collapseDuration(facts, { annual }) {
  const filtered = facts.filter((fact) => {
    if (!fact.start || !fact.end) return false;
    const duration = daysBetween(fact.start, fact.end);
    if (annual) {
      if (!fact.form || !fact.form.startsWith("10-K")) return false;
      return duration >= 300 && duration <= 380;
    }
    if (!fact.form || !fact.form.startsWith("10-Q")) return false;
    return duration >= 75 && duration <= 100;
  });

  const key = (fact) => (annual ? `${fact.fy}` : `${fact.fy}-${fact.fp}`);
  const byKey = new Map();
  for (const fact of filtered) {
    const existing = byKey.get(key(fact));
    if (!existing || new Date(fact.end) >= new Date(existing.end)) {
      byKey.set(key(fact), fact);
    }
  }
  return byKey;
}

/** Collapse instant facts (balance sheet) to one value per period-end date. */
function collapseInstant(facts, { annual }) {
  const filtered = facts.filter((fact) => {
    if (!fact.end) return false;
    if (annual) return fact.form && fact.form.startsWith("10-K");
    return fact.form && (fact.form.startsWith("10-Q") || fact.form.startsWith("10-K"));
  });

  // A fiscal-year-end balance sheet snapshot is tagged fp="FY", not "Q4" — normalize so it
  // lines up with the derived Q4 duration entries.
  const key = (fact) => (annual ? `${fact.fy}` : `${fact.fy}-${fact.fp === "FY" ? "Q4" : fact.fp}`);
  const byKey = new Map();
  for (const fact of filtered) {
    const existing = byKey.get(key(fact));
    if (!existing || new Date(fact.filed) >= new Date(existing.filed)) {
      byKey.set(key(fact), fact);
    }
  }
  return byKey;
}

/**
 * Cash-flow-statement lines (operating cash flow, capex, D&A) are required to be reported as
 * fiscal-year-to-date cumulative figures in each 10-Q, not discrete 3-month amounts — unlike
 * income statement lines, which SEC filers report discretely per quarter. This collapses the
 * raw facts by taking sequential differences of the YTD cumulative values to recover the
 * discrete quarter, keyed the same way as collapseDuration's quarterly output ("fy-fp").
 */
function collapseQuarterlyCumulative(facts) {
  const canonical = new Map(); // "fy-fp" -> most-recently-filed fact for that fiscal period
  for (const fact of facts) {
    if (!fact.form || !fact.start || !fact.end) continue;
    if (fact.fp === "FY" && !fact.form.startsWith("10-K")) continue;
    if (fact.fp !== "FY" && !fact.form.startsWith("10-Q")) continue;
    const key = `${fact.fy}-${fact.fp}`;
    const existing = canonical.get(key);
    if (!existing || new Date(fact.filed) >= new Date(existing.filed)) {
      canonical.set(key, fact);
    }
  }

  const fiscalYears = new Set(Array.from(canonical.keys()).map((k) => k.split("-")[0]));
  const discrete = new Map();

  for (const fy of fiscalYears) {
    const q1 = canonical.get(`${fy}-Q1`);
    const q2 = canonical.get(`${fy}-Q2`);
    const q3 = canonical.get(`${fy}-Q3`);
    const full = canonical.get(`${fy}-FY`);

    if (q1) discrete.set(`${fy}-Q1`, { ...q1, val: q1.val });
    if (q2 && q1) discrete.set(`${fy}-Q2`, { ...q2, val: q2.val - q1.val });
    if (q3 && q2) discrete.set(`${fy}-Q3`, { ...q3, val: q3.val - q2.val });
    if (full && q3) discrete.set(`${fy}-Q4`, { ...full, val: full.val - q3.val, derived: true });
  }

  return discrete;
}

module.exports = {
  fetchConcept,
  fetchFirstAvailable,
  collapseDuration,
  collapseInstant,
  collapseQuarterlyCumulative,
};
