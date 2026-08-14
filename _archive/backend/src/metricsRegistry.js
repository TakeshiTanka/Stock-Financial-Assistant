// Candidate GAAP tags per base metric, in preference order (companies vary in which they file under).
// "duration" metrics come from the income statement / cash flow statement (revenue, income, etc).
// "instant" metrics come from the balance sheet (a snapshot at period end).

const DURATION_METRICS = {
  revenue: {
    taxonomy: "us-gaap",
    tags: [
      "RevenueFromContractWithCustomerExcludingAssessedTax",
      "RevenueFromContractWithCustomerIncludingAssessedTax",
      "Revenues",
      "SalesRevenueNet",
      "SalesRevenueGoodsNet",
    ],
  },
  costOfRevenue: {
    taxonomy: "us-gaap",
    tags: ["CostOfGoodsAndServicesSold", "CostOfRevenue", "CostOfGoodsSold"],
  },
  grossProfit: { taxonomy: "us-gaap", tags: ["GrossProfit"] },
  ebit: { taxonomy: "us-gaap", tags: ["OperatingIncomeLoss"] },
  netIncome: { taxonomy: "us-gaap", tags: ["NetIncomeLoss", "ProfitLoss"] },
  operatingCashFlow: {
    taxonomy: "us-gaap",
    tags: [
      "NetCashProvidedByUsedInOperatingActivities",
      "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations",
    ],
  },
  capex: {
    taxonomy: "us-gaap",
    tags: [
      "PaymentsToAcquirePropertyPlantAndEquipment",
      "PaymentsForCapitalImprovements",
      "PaymentsToAcquireProductiveAssets",
    ],
  },
  depreciationAmortization: {
    taxonomy: "us-gaap",
    tags: [
      "DepreciationDepletionAndAmortization",
      "DepreciationAmortizationAndAccretionNet",
      "DepreciationAndAmortization",
      "Depreciation",
    ],
  },
  epsDiluted: { taxonomy: "us-gaap", tags: ["EarningsPerShareDiluted"] },
};

const INSTANT_METRICS = {
  cash: {
    taxonomy: "us-gaap",
    tags: [
      "CashAndCashEquivalentsAtCarryingValue",
      "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents",
    ],
  },
  longTermDebtNoncurrent: { taxonomy: "us-gaap", tags: ["LongTermDebtNoncurrent"] },
  longTermDebtCurrent: {
    taxonomy: "us-gaap",
    tags: ["LongTermDebtCurrent", "LongTermDebtCurrentMaturities", "DebtCurrent"],
  },
  longTermDebtTotal: { taxonomy: "us-gaap", tags: ["LongTermDebt"] },
  sharesOutstanding: {
    taxonomy: "dei",
    tags: ["EntityCommonStockSharesOutstanding"],
    fallback: { taxonomy: "us-gaap", tags: ["CommonStockSharesOutstanding"] },
  },
};

// The metrics actually surfaced on the dashboard (base + derived).
const DASHBOARD_METRICS = [
  { key: "revenue", label: "Revenue", unit: "usd" },
  { key: "grossProfit", label: "Gross Profit", unit: "usd" },
  { key: "ebitda", label: "EBITDA", unit: "usd" },
  { key: "ebit", label: "EBIT", unit: "usd" },
  { key: "netIncome", label: "Net Income", unit: "usd" },
  { key: "freeCashFlow", label: "Free Cash Flow", unit: "usd" },
  { key: "operatingCashFlow", label: "Operating Cash Flow", unit: "usd" },
  { key: "epsDiluted", label: "EPS (Diluted)", unit: "usdPerShare" },
  { key: "sharesOutstanding", label: "Shares Outstanding", unit: "shares" },
  { key: "capex", label: "CapEx", unit: "usd" },
  { key: "cash", label: "Cash", unit: "usd" },
  { key: "debt", label: "Debt", unit: "usd" },
];

module.exports = { DURATION_METRICS, INSTANT_METRICS, DASHBOARD_METRICS };
