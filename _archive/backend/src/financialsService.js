const fs = require("fs");
const path = require("path");
const ExcelJS = require("exceljs");
const { lookupCik } = require("./tickerMap");
const {
  fetchFirstAvailable,
  collapseDuration,
  collapseInstant,
  collapseQuarterlyCumulative,
} = require("./xbrlClient");
const { DURATION_METRICS, INSTANT_METRICS } = require("./metricsRegistry");

const CACHE_DIR = path.join(__dirname, "..", "data", "filings");
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const ANNUAL_YEARS_TO_KEEP = 10;
const QUARTERS_TO_KEEP = 16; // 4 years of quarters, enough for TTM + trend

function cachePath(symbol) {
  return path.join(CACHE_DIR, `${symbol}.xlsx`);
}

async function fetchBaseMetrics(cik) {
  const duration = {};
  const durationTags = {};
  for (const [key, def] of Object.entries(DURATION_METRICS)) {
    const result = await fetchFirstAvailable(cik, def.taxonomy, def.tags);
    duration[key] = result ? result.facts : [];
    durationTags[key] = result ? result.tag : null;
  }

  const instant = {};
  const instantTags = {};
  for (const [key, def] of Object.entries(INSTANT_METRICS)) {
    let result = await fetchFirstAvailable(cik, def.taxonomy, def.tags);
    if (!result && def.fallback) {
      result = await fetchFirstAvailable(cik, def.fallback.taxonomy, def.fallback.tags);
    }
    instant[key] = result ? result.facts : [];
    instantTags[key] = result ? result.tag : null;
  }

  return { duration, instant, durationTags, instantTags };
}

function buildAnnualPeriods(duration, instant) {
  const collapsedDuration = {};
  for (const key of Object.keys(duration)) {
    collapsedDuration[key] = mapToObject(collapseDuration(duration[key], { annual: true }));
  }
  const collapsedInstant = {};
  for (const key of Object.keys(instant)) {
    collapsedInstant[key] = mapToObject(collapseInstant(instant[key], { annual: true }));
  }

  const fiscalYears = Object.keys(collapsedDuration.revenue)
    .map(Number)
    .sort((a, b) => a - b)
    .slice(-ANNUAL_YEARS_TO_KEEP);

  return fiscalYears.map((fy) => buildPeriod(String(fy), fy, collapsedDuration, collapsedInstant));
}

function buildPeriod(periodKey, fy, collapsedDuration, collapsedInstant) {
  const val = (map) => {
    const fact = map[periodKey];
    return fact ? fact.val : null;
  };

  const anchor = collapsedDuration.revenue[periodKey] || collapsedDuration.netIncome[periodKey];

  const revenue = val(collapsedDuration.revenue);
  const costOfRevenue = val(collapsedDuration.costOfRevenue);
  const grossProfitTagged = val(collapsedDuration.grossProfit);
  const grossProfit =
    grossProfitTagged != null
      ? grossProfitTagged
      : revenue != null && costOfRevenue != null
        ? revenue - costOfRevenue
        : null;

  const ebit = val(collapsedDuration.ebit);
  const depreciationAmortization = val(collapsedDuration.depreciationAmortization);
  const ebitda = ebit != null && depreciationAmortization != null ? ebit + depreciationAmortization : null;

  const operatingCashFlow = val(collapsedDuration.operatingCashFlow);
  const capex = val(collapsedDuration.capex);
  const freeCashFlow = operatingCashFlow != null && capex != null ? operatingCashFlow - capex : null;

  const longTermDebtNoncurrent = val(collapsedInstant.longTermDebtNoncurrent);
  const longTermDebtCurrent = val(collapsedInstant.longTermDebtCurrent);
  const longTermDebtTotal = val(collapsedInstant.longTermDebtTotal);
  const debt =
    longTermDebtNoncurrent != null || longTermDebtCurrent != null
      ? (longTermDebtNoncurrent || 0) + (longTermDebtCurrent || 0)
      : longTermDebtTotal;

  return {
    fiscalYear: fy,
    periodEnd: anchor ? anchor.end : null,
    filed: anchor ? anchor.filed : null,
    form: anchor ? anchor.form : null,
    derived: false,
    metrics: {
      revenue,
      grossProfit,
      ebit,
      ebitda,
      netIncome: val(collapsedDuration.netIncome),
      operatingCashFlow,
      capex,
      freeCashFlow,
      epsDiluted: val(collapsedDuration.epsDiluted),
      cash: val(collapsedInstant.cash),
      debt: debt != null ? debt : null,
      sharesOutstanding: val(collapsedInstant.sharesOutstanding),
    },
  };
}

// Income-statement lines: SEC filers report these as discrete 3-month amounts each quarter.
const DISCRETE_FLOW_KEYS = ["revenue", "costOfRevenue", "grossProfit", "ebit", "netIncome"];

// Cash-flow-statement lines: required to be reported fiscal-year-to-date cumulative in each
// 10-Q, so they need sequential differencing instead — see collapseQuarterlyCumulative.
const CUMULATIVE_FLOW_KEYS = ["operatingCashFlow", "capex", "depreciationAmortization"];

/** SEC doesn't publish a standalone Q4 filing — derive it as Annual - (Q1+Q2+Q3) when all three are present. */
function deriveQ4(collapsedDurationAnnual, collapsedDurationQuarterly) {
  for (const key of DISCRETE_FLOW_KEYS) {
    const annualMap = collapsedDurationAnnual[key];
    const quarterlyMap = collapsedDurationQuarterly[key];
    for (const fy of Object.keys(annualMap)) {
      const q4Key = `${fy}-Q4`;
      if (quarterlyMap[q4Key]) continue;
      const q1 = quarterlyMap[`${fy}-Q1`];
      const q2 = quarterlyMap[`${fy}-Q2`];
      const q3 = quarterlyMap[`${fy}-Q3`];
      if (!q1 || !q2 || !q3) continue;
      const annual = annualMap[fy];
      quarterlyMap[q4Key] = {
        val: annual.val - q1.val - q2.val - q3.val,
        end: annual.end,
        filed: annual.filed,
        form: annual.form,
        fy: Number(fy),
        fp: "Q4",
        derived: true,
      };
    }
  }
}

function buildQuarterlyPeriods(duration, instant) {
  const collapsedDurationAnnual = {};
  const collapsedDurationQuarterly = {};
  for (const key of Object.keys(duration)) {
    collapsedDurationAnnual[key] = mapToObject(collapseDuration(duration[key], { annual: true }));
    collapsedDurationQuarterly[key] = CUMULATIVE_FLOW_KEYS.includes(key)
      ? mapToObject(collapseQuarterlyCumulative(duration[key]))
      : mapToObject(collapseDuration(duration[key], { annual: false }));
  }
  deriveQ4(collapsedDurationAnnual, collapsedDurationQuarterly);

  const collapsedInstant = {};
  for (const key of Object.keys(instant)) {
    collapsedInstant[key] = mapToObject(collapseInstant(instant[key], { annual: false }));
  }

  const periodKeys = Object.keys(collapsedDurationQuarterly.revenue)
    .sort((a, b) => {
      const [fyA, fpA] = a.split("-");
      const [fyB, fpB] = b.split("-");
      if (fyA !== fyB) return Number(fyA) - Number(fyB);
      return fpA.localeCompare(fpB);
    })
    .slice(-QUARTERS_TO_KEEP);

  return periodKeys.map((periodKey) => {
    const [fy, fp] = periodKey.split("-");
    const period = buildPeriod(periodKey, Number(fy), collapsedDurationQuarterly, collapsedInstant);
    period.fiscalQuarter = fp;
    period.derived = Boolean(collapsedDurationQuarterly.revenue[periodKey]?.derived);
    return period;
  });
}

function mapToObject(map) {
  return Object.fromEntries(map.entries());
}

function computeTtm(quarterlyPeriods) {
  if (quarterlyPeriods.length < 4) return null;
  const lastFour = quarterlyPeriods.slice(-4);
  const flowKeys = [
    "revenue",
    "grossProfit",
    "ebit",
    "ebitda",
    "netIncome",
    "operatingCashFlow",
    "capex",
    "freeCashFlow",
    "epsDiluted",
  ];
  const stockKeys = ["cash", "debt", "sharesOutstanding"];

  const metrics = {};
  for (const key of flowKeys) {
    const values = lastFour.map((p) => p.metrics[key]);
    metrics[key] = values.every((v) => v != null) ? values.reduce((a, b) => a + b, 0) : null;
  }
  const latest = lastFour[lastFour.length - 1];
  for (const key of stockKeys) {
    metrics[key] = latest.metrics[key];
  }

  // Diluted EPS isn't reported for the synthetic Q4 quarter, so a straight sum of the four
  // quarters is often unavailable. Fall back to TTM net income / latest diluted share count,
  // the standard approximation data providers use when a direct sum isn't possible.
  if (metrics.epsDiluted == null && metrics.netIncome != null && metrics.sharesOutstanding) {
    metrics.epsDiluted = metrics.netIncome / metrics.sharesOutstanding;
  }

  return {
    fiscalYear: latest.fiscalYear,
    fiscalQuarter: "TTM",
    periodEnd: latest.periodEnd,
    filed: latest.filed,
    form: "TTM (sum of last 4 quarters)",
    derived: lastFour.some((p) => p.derived),
    metrics,
  };
}

async function writeCache(symbol, name, cik, tags, annualPeriods, quarterlyPeriods) {
  const workbook = new ExcelJS.Workbook();
  const columns = [
    { header: "Period", key: "period", width: 12 },
    { header: "Period End", key: "periodEnd", width: 14 },
    { header: "Filed", key: "filed", width: 14 },
    { header: "Form", key: "form", width: 10 },
    { header: "Derived", key: "derived", width: 10 },
    { header: "Revenue", key: "revenue", width: 18 },
    { header: "Gross Profit", key: "grossProfit", width: 18 },
    { header: "EBITDA", key: "ebitda", width: 18 },
    { header: "EBIT", key: "ebit", width: 18 },
    { header: "Net Income", key: "netIncome", width: 18 },
    { header: "Free Cash Flow", key: "freeCashFlow", width: 18 },
    { header: "Operating Cash Flow", key: "operatingCashFlow", width: 20 },
    { header: "EPS Diluted", key: "epsDiluted", width: 14 },
    { header: "Shares Outstanding", key: "sharesOutstanding", width: 20 },
    { header: "CapEx", key: "capex", width: 18 },
    { header: "Cash", key: "cash", width: 18 },
    { header: "Debt", key: "debt", width: 18 },
  ];

  const addSheet = (name, periods, periodLabel) => {
    const sheet = workbook.addWorksheet(name);
    sheet.columns = columns;
    for (const p of periods) {
      sheet.addRow({
        period: periodLabel(p),
        periodEnd: p.periodEnd,
        filed: p.filed,
        form: p.form,
        derived: p.derived ? "yes" : "",
        ...p.metrics,
      });
    }
  };

  addSheet("Annual", annualPeriods, (p) => String(p.fiscalYear));
  addSheet("Quarterly", quarterlyPeriods, (p) => `${p.fiscalYear} ${p.fiscalQuarter}`);

  const metaSheet = workbook.addWorksheet("Meta");
  metaSheet.addRows([
    ["Symbol", symbol],
    ["Name", name],
    ["CIK", cik],
    [],
    ["Metric", "XBRL Tag Used"],
    ...Object.entries(tags).map(([key, tag]) => [key, tag || "(not filed)"]),
  ]);

  fs.mkdirSync(CACHE_DIR, { recursive: true });
  await workbook.xlsx.writeFile(cachePath(symbol));
}

async function readCache(symbol) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(cachePath(symbol));

  const parseSheet = (sheetName, isQuarterly) => {
    const sheet = workbook.getWorksheet(sheetName);
    const periods = [];
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const values = row.values;
      const [
        ,
        period,
        periodEnd,
        filed,
        form,
        derived,
        revenue,
        grossProfit,
        ebitda,
        ebit,
        netIncome,
        freeCashFlow,
        operatingCashFlow,
        epsDiluted,
        sharesOutstanding,
        capex,
        cash,
        debt,
      ] = values;
      const entry = {
        periodEnd,
        filed,
        form,
        derived: derived === "yes",
        metrics: {
          revenue,
          grossProfit,
          ebitda,
          ebit,
          netIncome,
          freeCashFlow,
          operatingCashFlow,
          epsDiluted,
          sharesOutstanding,
          capex,
          cash,
          debt,
        },
      };
      if (isQuarterly) {
        const [fy, fp] = String(period).split(" ");
        entry.fiscalYear = Number(fy);
        entry.fiscalQuarter = fp;
      } else {
        entry.fiscalYear = Number(period);
      }
      periods.push(entry);
    });
    return periods;
  };

  const metaSheet = workbook.getWorksheet("Meta");
  let name = null;
  let cik = null;
  metaSheet.eachRow((row) => {
    const [, key, value] = row.values;
    if (key === "Name") name = value;
    if (key === "CIK") cik = value;
  });

  return {
    name,
    cik,
    annual: parseSheet("Annual", false),
    quarterly: parseSheet("Quarterly", true),
  };
}

function isCacheFresh(symbol) {
  const file = cachePath(symbol);
  if (!fs.existsSync(file)) return false;
  return Date.now() - fs.statSync(file).mtimeMs < CACHE_TTL_MS;
}

async function getFinancials(symbol) {
  const upperSymbol = symbol.toUpperCase();

  if (isCacheFresh(upperSymbol)) {
    const cached = await readCache(upperSymbol);
    return {
      symbol: upperSymbol,
      name: cached.name,
      cik: cached.cik,
      annual: cached.annual,
      quarterly: cached.quarterly,
      ttm: computeTtm(cached.quarterly),
      source: "SEC EDGAR XBRL (cached, derived from 10-K/10-Q filings)",
    };
  }

  const identity = await lookupCik(upperSymbol);
  if (!identity) {
    return { error: "not_found", message: `${upperSymbol} was not found in SEC's ticker directory.` };
  }

  const { duration, instant, durationTags, instantTags } = await fetchBaseMetrics(identity.cik);

  if (!duration.revenue.length) {
    return {
      error: "no_data",
      message: `No revenue figures were found in SEC filings for ${upperSymbol}.`,
    };
  }

  const annualPeriods = buildAnnualPeriods(duration, instant);
  const quarterlyPeriods = buildQuarterlyPeriods(duration, instant);

  await writeCache(
    upperSymbol,
    identity.title,
    identity.cik,
    { ...durationTags, ...instantTags },
    annualPeriods,
    quarterlyPeriods
  );

  return {
    symbol: upperSymbol,
    name: identity.title,
    cik: identity.cik,
    annual: annualPeriods,
    quarterly: quarterlyPeriods,
    ttm: computeTtm(quarterlyPeriods),
    source: "SEC EDGAR XBRL (derived from 10-K/10-Q filings)",
  };
}

module.exports = { getFinancials };
