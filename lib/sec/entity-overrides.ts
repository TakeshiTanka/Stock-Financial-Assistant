/**
 * Ticker-to-CIK overrides for corporate reorganizations.
 *
 * SEC's `company_tickers.json` maps each ticker to exactly one CIK — the entity
 * that currently files under it. When a company reorganizes under a new holding
 * company, the ticker moves to a freshly registered CIK with almost no filing
 * history, while the decade of financial data stays under the predecessor.
 * Nothing in the SEC data links the two, so the mapping has to be stated.
 *
 * Keep this table small, and record the evidence for each entry: an override is
 * a claim that two CIKs are the same economic entity, which is exactly the kind
 * of assertion that should be auditable rather than buried in a heuristic.
 */
export interface EntityOverride {
  ticker: string;
  /** The CIK that actually holds the filing history. */
  cik: string;
  /** The CIK SEC's ticker file points at, kept so the override can be re-checked. */
  supersedes: string;
  reason: string;
}

export const ENTITY_OVERRIDES: EntityOverride[] = [
  {
    ticker: "XOM",
    cik: "0000034088",
    supersedes: "0002115436",
    reason:
      "2025 holding-company reorganization. The ticker points at ExxonMobil Holdings Corp, " +
      "which carries 4 revenue facts; Exxon Mobil Corporation (CIK 34088) carries 127 and the " +
      "full statement history. Both report entityName 'Exxon Mobil Corporation' in companyfacts.",
  },
];

const BY_TICKER = new Map(ENTITY_OVERRIDES.map((o) => [o.ticker, o]));

export function overrideForTicker(ticker: string): EntityOverride | null {
  return BY_TICKER.get(ticker.toUpperCase()) ?? null;
}
