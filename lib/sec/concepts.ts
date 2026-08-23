import type { LineItemKey, Statement } from "@/lib/types";

/**
 * Maps our canonical line items onto the us-gaap tags companies actually file.
 *
 * Filers have real latitude in tag choice, so each line item lists candidates in
 * priority order. We merge facts from every matching tag rather than stopping at
 * the first hit: a company may report revenue under one tag in its 10-K and a
 * different one in its 10-Q, and taking only the first would silently drop years.
 *
 * `kind` matters for period alignment:
 *   - "duration": measured over a span (income statement, cash flow)
 *   - "instant":  measured at a point in time (balance sheet)
 * `cumulative` marks duration concepts that filers report fiscal-year-to-date in
 * interim filings — cash flow lines — which must be differenced to get a quarter.
 * `quarterlyDerivation` explicitly marks non-cumulative flows that can be
 * reconstructed by subtracting compatible fiscal-year-to-date contexts.
 */
export interface ConceptDef {
  key: LineItemKey;
  label: string;
  statement: Statement;
  kind: "duration" | "instant";
  taxonomy: "us-gaap" | "dei";
  tags: string[];
  cumulative?: boolean;
  quarterlyDerivation?: "additive";
  /** Flip sign so the value reads naturally (e.g. capex as a positive outflow). */
  negate?: boolean;
  /** Indentation level for statement display. */
  depth?: number;
  /** Render as a subtotal row. */
  emphasis?: boolean;
  unit?: "USD" | "shares" | "USD/shares";
}

export const CONCEPTS: ConceptDef[] = [
  // ---------------------------------------------------------------- Income
  {
    key: "revenue",
    label: "Revenue",
    statement: "income",
    kind: "duration",
    taxonomy: "us-gaap",
    quarterlyDerivation: "additive",
    emphasis: true,
    tags: [
      "RevenueFromContractWithCustomerExcludingAssessedTax",
      "RevenueFromContractWithCustomerIncludingAssessedTax",
      "Revenues",
      "SalesRevenueNet",
      "SalesRevenueGoodsNet",
      // Banks report top line net of interest expense; this is the closest
      // analogue to revenue for them. Kept last so it is only reached by filers
      // that report nothing above — tags are tried in order, not merged.
      "RevenuesNetOfInterestExpense",
      "InterestAndDividendIncomeOperating",
    ],
  },
  {
    key: "costOfRevenue",
    label: "Cost of Revenue",
    statement: "income",
    kind: "duration",
    taxonomy: "us-gaap",
    quarterlyDerivation: "additive",
    depth: 1,
    tags: ["CostOfGoodsAndServicesSold", "CostOfRevenue", "CostOfGoodsSold", "CostOfServices"],
  },
  {
    key: "grossProfit",
    label: "Gross Profit",
    statement: "income",
    kind: "duration",
    taxonomy: "us-gaap",
    quarterlyDerivation: "additive",
    emphasis: true,
    tags: ["GrossProfit"],
  },
  {
    key: "researchAndDevelopment",
    label: "Research & Development",
    statement: "income",
    kind: "duration",
    taxonomy: "us-gaap",
    quarterlyDerivation: "additive",
    depth: 1,
    tags: ["ResearchAndDevelopmentExpense"],
  },
  {
    key: "sellingGeneralAndAdmin",
    label: "Selling, General & Admin",
    statement: "income",
    kind: "duration",
    taxonomy: "us-gaap",
    quarterlyDerivation: "additive",
    depth: 1,
    tags: [
      "SellingGeneralAndAdministrativeExpense",
      "GeneralAndAdministrativeExpense",
      "SellingAndMarketingExpense",
    ],
  },
  {
    key: "operatingExpenses",
    label: "Total Operating Expenses",
    statement: "income",
    kind: "duration",
    taxonomy: "us-gaap",
    quarterlyDerivation: "additive",
    depth: 1,
    tags: ["OperatingExpenses", "CostsAndExpenses"],
  },
  {
    key: "operatingIncome",
    label: "Operating Income",
    statement: "income",
    kind: "duration",
    taxonomy: "us-gaap",
    quarterlyDerivation: "additive",
    emphasis: true,
    tags: ["OperatingIncomeLoss"],
  },
  {
    key: "interestExpense",
    label: "Interest Expense",
    statement: "income",
    kind: "duration",
    taxonomy: "us-gaap",
    quarterlyDerivation: "additive",
    depth: 1,
    tags: ["InterestExpense", "InterestExpenseNonoperating", "InterestIncomeExpenseNet"],
  },
  {
    key: "pretaxIncome",
    label: "Pretax Income",
    statement: "income",
    kind: "duration",
    taxonomy: "us-gaap",
    quarterlyDerivation: "additive",
    tags: [
      "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
      "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments",
      "IncomeLossFromContinuingOperationsBeforeIncomeTaxesDomestic",
    ],
  },
  {
    key: "incomeTaxExpense",
    label: "Income Tax Expense",
    statement: "income",
    kind: "duration",
    taxonomy: "us-gaap",
    quarterlyDerivation: "additive",
    depth: 1,
    tags: ["IncomeTaxExpenseBenefit"],
  },
  {
    key: "netIncome",
    label: "Net Income",
    statement: "income",
    kind: "duration",
    taxonomy: "us-gaap",
    quarterlyDerivation: "additive",
    emphasis: true,
    tags: ["NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic"],
  },
  {
    key: "epsBasic",
    label: "EPS (Basic)",
    statement: "income",
    kind: "duration",
    taxonomy: "us-gaap",
    unit: "USD/shares",
    tags: ["EarningsPerShareBasic"],
  },
  {
    key: "epsDiluted",
    label: "EPS (Diluted)",
    statement: "income",
    kind: "duration",
    taxonomy: "us-gaap",
    unit: "USD/shares",
    tags: ["EarningsPerShareDiluted"],
  },
  {
    key: "sharesBasic",
    label: "Weighted Avg Shares (Basic)",
    statement: "income",
    kind: "duration",
    taxonomy: "us-gaap",
    unit: "shares",
    tags: ["WeightedAverageNumberOfSharesOutstandingBasic"],
  },
  {
    key: "sharesDiluted",
    label: "Weighted Avg Shares (Diluted)",
    statement: "income",
    kind: "duration",
    taxonomy: "us-gaap",
    unit: "shares",
    tags: ["WeightedAverageNumberOfDilutedSharesOutstanding"],
  },

  // --------------------------------------------------------------- Balance
  {
    key: "cashAndEquivalents",
    label: "Cash & Equivalents",
    statement: "balance",
    kind: "instant",
    taxonomy: "us-gaap",
    depth: 1,
    tags: [
      "CashAndCashEquivalentsAtCarryingValue",
      "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents",
    ],
  },
  {
    key: "shortTermInvestments",
    label: "Short-Term Investments",
    statement: "balance",
    kind: "instant",
    taxonomy: "us-gaap",
    depth: 1,
    tags: ["ShortTermInvestments", "MarketableSecuritiesCurrent", "AvailableForSaleSecuritiesDebtSecuritiesCurrent"],
  },
  {
    key: "receivables",
    label: "Accounts Receivable",
    statement: "balance",
    kind: "instant",
    taxonomy: "us-gaap",
    depth: 1,
    tags: ["AccountsReceivableNetCurrent", "ReceivablesNetCurrent"],
  },
  {
    key: "inventory",
    label: "Inventory",
    statement: "balance",
    kind: "instant",
    taxonomy: "us-gaap",
    depth: 1,
    tags: ["InventoryNet"],
  },
  {
    key: "totalCurrentAssets",
    label: "Total Current Assets",
    statement: "balance",
    kind: "instant",
    taxonomy: "us-gaap",
    tags: ["AssetsCurrent"],
  },
  {
    key: "totalAssets",
    label: "Total Assets",
    statement: "balance",
    kind: "instant",
    taxonomy: "us-gaap",
    emphasis: true,
    tags: ["Assets"],
  },
  {
    key: "accountsPayable",
    label: "Accounts Payable",
    statement: "balance",
    kind: "instant",
    taxonomy: "us-gaap",
    depth: 1,
    tags: ["AccountsPayableCurrent", "AccountsPayableAndAccruedLiabilitiesCurrent"],
  },
  {
    key: "totalCurrentLiabilities",
    label: "Total Current Liabilities",
    statement: "balance",
    kind: "instant",
    taxonomy: "us-gaap",
    tags: ["LiabilitiesCurrent"],
  },
  {
    key: "totalDebt",
    label: "Total Debt",
    statement: "balance",
    kind: "instant",
    taxonomy: "us-gaap",
    emphasis: true,
    // Some real-estate filers report one aggregate notes-payable balance while
    // separately disclosing only the current maturity bucket. The resolver
    // compares this aggregate with the component sum rather than adding them.
    tags: ["NotesPayable"],
  },
  {
    key: "shortTermDebt",
    label: "Short-Term Debt",
    statement: "balance",
    kind: "instant",
    taxonomy: "us-gaap",
    depth: 1,
    // `LoansPayableCurrent` is the current portion of loans payable — short-term
    // debt by any reading. Bare `LoansPayable` is deliberately excluded: filers
    // use it for both the total and the noncurrent portion, so mapping it to
    // long-term debt risks double counting against this line.
    tags: [
      "LongTermDebtCurrent",
      "ShortTermBorrowings",
      "DebtCurrent",
      "CommercialPaper",
      "LoansPayableCurrent",
    ],
  },
  {
    key: "longTermDebt",
    label: "Long-Term Debt",
    statement: "balance",
    kind: "instant",
    taxonomy: "us-gaap",
    depth: 1,
    tags: ["LongTermDebtNoncurrent", "LongTermDebt"],
  },
  {
    key: "totalLiabilities",
    label: "Total Liabilities",
    statement: "balance",
    kind: "instant",
    taxonomy: "us-gaap",
    emphasis: true,
    tags: ["Liabilities"],
  },
  {
    key: "totalEquity",
    label: "Total Shareholders' Equity",
    statement: "balance",
    kind: "instant",
    taxonomy: "us-gaap",
    emphasis: true,
    tags: [
      "StockholdersEquity",
      "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest",
    ],
  },
  {
    // Equity attributable to outside owners of consolidated subsidiaries. Sits
    // outside StockholdersEquity, so without it the balance sheet appears not to
    // balance for filers with large joint-venture structures — NextEra carries
    // nearly $12B here, Prologis $4.6B.
    key: "minorityInterest",
    label: "Noncontrolling Interests",
    statement: "balance",
    kind: "instant",
    taxonomy: "us-gaap",
    depth: 1,
    tags: ["MinorityInterest", "RedeemableNoncontrollingInterestEquityCarryingAmount"],
  },
  {
    // Redeemable instruments — typically pre-IPO convertible preferred — that
    // are neither liability nor permanent equity and sit between the two on the
    // balance sheet. Without it, pre-IPO years appear to have negative equity
    // far exceeding assets.
    key: "temporaryEquity",
    label: "Temporary Equity",
    statement: "balance",
    kind: "instant",
    taxonomy: "us-gaap",
    depth: 1,
    tags: [
      "TemporaryEquityCarryingAmountAttributableToParent",
      "TemporaryEquityCarryingAmountIncludingPortionAttributableToNoncontrollingInterests",
    ],
  },
  {
    key: "retainedEarnings",
    label: "Retained Earnings",
    statement: "balance",
    kind: "instant",
    taxonomy: "us-gaap",
    depth: 1,
    tags: ["RetainedEarningsAccumulatedDeficit"],
  },
  {
    key: "sharesOutstanding",
    label: "Shares Outstanding",
    statement: "balance",
    kind: "instant",
    taxonomy: "us-gaap",
    unit: "shares",
    tags: ["CommonStockSharesOutstanding", "CommonStockSharesIssued"],
  },
  {
    // The cover-page share count every filer must state under Regulation S-K,
    // in the dei taxonomy rather than us-gaap. It is the most current count
    // available — dated at the filing, not the period end — and exists for
    // issuers whose us-gaap share concepts are absent, including several
    // dual-class filers. Kept separate from `sharesOutstanding` because it is
    // a different measurement date, not an alias.
    key: "coverPageShares",
    label: "Shares Outstanding (cover page)",
    statement: "balance",
    kind: "instant",
    taxonomy: "dei",
    unit: "shares",
    tags: ["EntityCommonStockSharesOutstanding"],
  },

  // ------------------------------------------------------------- Cash flow
  {
    key: "operatingCashFlow",
    label: "Operating Cash Flow",
    statement: "cashflow",
    kind: "duration",
    taxonomy: "us-gaap",
    cumulative: true,
    emphasis: true,
    tags: [
      "NetCashProvidedByUsedInOperatingActivities",
      "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations",
    ],
  },
  {
    key: "capex",
    label: "Capital Expenditures",
    statement: "cashflow",
    kind: "duration",
    taxonomy: "us-gaap",
    cumulative: true,
    depth: 1,
    tags: [
      "PaymentsToAcquirePropertyPlantAndEquipment",
      "PaymentsToAcquireProductiveAssets",
      "PaymentsForCapitalImprovements",
    ],
  },
  {
    key: "depreciationAmortization",
    label: "Depreciation & Amortization",
    statement: "cashflow",
    kind: "duration",
    taxonomy: "us-gaap",
    cumulative: true,
    depth: 1,
    tags: [
      "DepreciationDepletionAndAmortization",
      "DepreciationAmortizationAndAccretionNet",
      "DepreciationAndAmortization",
      "Depreciation",
    ],
  },
  {
    key: "stockBasedCompensation",
    label: "Stock-Based Compensation",
    statement: "cashflow",
    kind: "duration",
    taxonomy: "us-gaap",
    cumulative: true,
    depth: 1,
    tags: ["ShareBasedCompensation", "AllocatedShareBasedCompensationExpense"],
  },
  {
    key: "investingCashFlow",
    label: "Investing Cash Flow",
    statement: "cashflow",
    kind: "duration",
    taxonomy: "us-gaap",
    cumulative: true,
    tags: [
      "NetCashProvidedByUsedInInvestingActivities",
      "NetCashProvidedByUsedInInvestingActivitiesContinuingOperations",
    ],
  },
  {
    key: "financingCashFlow",
    label: "Financing Cash Flow",
    statement: "cashflow",
    kind: "duration",
    taxonomy: "us-gaap",
    cumulative: true,
    tags: [
      "NetCashProvidedByUsedInFinancingActivities",
      "NetCashProvidedByUsedInFinancingActivitiesContinuingOperations",
    ],
  },
  {
    key: "dividendsPaid",
    label: "Dividends Paid",
    statement: "cashflow",
    kind: "duration",
    taxonomy: "us-gaap",
    cumulative: true,
    depth: 1,
    tags: [
      "PaymentsOfDividendsCommonStock",
      "PaymentsOfDividends",
      "PaymentsOfDistributionsToAffiliates",
    ],
  },
  {
    key: "buybacks",
    label: "Share Repurchases",
    statement: "cashflow",
    kind: "duration",
    taxonomy: "us-gaap",
    cumulative: true,
    depth: 1,
    // Cash actually paid to repurchase stock. Deliberately not
    // TreasuryStockValueAcquired... , which is a balance-sheet movement and
    // includes shares withheld to settle employee tax obligations — never a
    // capital-allocation decision.
    tags: ["PaymentsForRepurchaseOfCommonStock"],
  },
  {
    key: "acquisitions",
    label: "Acquisitions, Net of Cash Acquired",
    statement: "cashflow",
    kind: "duration",
    taxonomy: "us-gaap",
    cumulative: true,
    depth: 1,
    // Business combinations only. Purchases of securities and other investments
    // are a treasury operation, not capital deployed into the business, and
    // conflating them would make a company parking cash in bonds look like a
    // serial acquirer. `NetOfCashAcquired` is preferred because it is what the
    // great majority of filers tag; the gross variant follows for the rest, and
    // the difference is disclosed rather than smoothed over.
    tags: [
      "PaymentsToAcquireBusinessesNetOfCashAcquired",
      "PaymentsToAcquireBusinessesGross",
      "PaymentsToAcquireBusinessTwoNetOfCashAcquired",
    ],
  },
  /*
   * Debt issuance and repayment are split by maturity rather than resolved from
   * one list, because most filers do not report a single aggregate.
   *
   * Amazon reports long-term and short-term repayments separately and its
   * aggregate `RepaymentsOfDebt` stopped being used years ago, so a
   * priority-ordered single concept would have silently returned a stale
   * partial figure. Summing every matching tag instead would double count any
   * filer that reports both an aggregate and its parts.
   *
   * The resolution is two disjoint buckets — long-term and short-term — each
   * resolved by tag priority, with a whole-debt aggregate available only when
   * neither bucket reports. `lib/capital-allocation.ts` combines them.
   *
   * Net tags such as `ProceedsFromRepaymentsOfShortTermDebt...` are excluded
   * from every bucket: they net issuance against repayment and belong to
   * neither line. `ProceedsFromSaleOfAvailableForSaleSecuritiesDebt` is
   * excluded for a different reason — it is a securities sale, not borrowing.
   */
  {
    key: "debtIssuedLongTerm",
    label: "Long-Term Debt Issued",
    statement: "cashflow",
    kind: "duration",
    taxonomy: "us-gaap",
    cumulative: true,
    depth: 1,
    tags: [
      "ProceedsFromIssuanceOfLongTermDebt",
      "ProceedsFromIssuanceOfLongTermDebtAndCapitalSecuritiesNet",
      "ProceedsFromDebtMaturingInMoreThanThreeMonths",
      "ProceedsFromDebtNetOfIssuanceCosts",
      "ProceedsFromIssuanceOfSeniorLongTermDebt",
      "ProceedsFromIssuanceOfUnsecuredDebt",
    ],
  },
  {
    key: "debtIssuedShortTerm",
    label: "Short-Term Debt Issued",
    statement: "cashflow",
    kind: "duration",
    taxonomy: "us-gaap",
    cumulative: true,
    depth: 1,
    tags: [
      "ProceedsFromShortTermDebt",
      "ProceedsFromIssuanceOfCommercialPaper",
      "ProceedsFromLinesOfCredit",
      "ProceedsFromNotesPayable",
    ],
  },
  {
    key: "debtIssuedAggregate",
    label: "Debt Issued (Aggregate)",
    statement: "cashflow",
    kind: "duration",
    taxonomy: "us-gaap",
    cumulative: true,
    depth: 1,
    tags: ["ProceedsFromIssuanceOfDebt"],
  },
  {
    key: "debtRepaidLongTerm",
    label: "Long-Term Debt Repaid",
    statement: "cashflow",
    kind: "duration",
    taxonomy: "us-gaap",
    cumulative: true,
    depth: 1,
    tags: [
      "RepaymentsOfLongTermDebt",
      "RepaymentsOfDebtMaturingInMoreThanThreeMonths",
      "RepaymentsOfSeniorDebt",
      "RepaymentsOfLongTermDebtAndCapitalSecurities",
    ],
  },
  {
    key: "debtRepaidShortTerm",
    label: "Short-Term Debt Repaid",
    statement: "cashflow",
    kind: "duration",
    taxonomy: "us-gaap",
    cumulative: true,
    depth: 1,
    tags: [
      "RepaymentsOfShortTermDebt",
      "RepaymentsOfCommercialPaper",
      "RepaymentsOfLinesOfCredit",
      "RepaymentsOfNotesPayable",
    ],
  },
  {
    key: "debtRepaidAggregate",
    label: "Debt Repaid (Aggregate)",
    statement: "cashflow",
    kind: "duration",
    taxonomy: "us-gaap",
    cumulative: true,
    depth: 1,
    tags: ["RepaymentsOfDebt"],
  },
];

export const CONCEPT_BY_KEY = new Map(CONCEPTS.map((c) => [c.key, c]));

export function conceptsFor(statement: Statement): ConceptDef[] {
  return CONCEPTS.filter((c) => c.statement === statement);
}
