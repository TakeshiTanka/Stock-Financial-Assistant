# Equity Research Platform

Ten years of as-reported US financial statements from SEC EDGAR, computed ratios, and charts built
to be exported straight into a presentation. No API keys, no database, no accounts.

```bash
npm run dev
```

Then open http://localhost:3000 and search a ticker.

## What it does

| Tab | Contents |
|---|---|
| **Overview** | Headline metrics, revenue vs. net income, margins, free cash flow, 10-year price |
| **Financials** | Income statement, balance sheet, cash flow — 10 annual or 12 quarterly periods |
| **Ratios** | ~25 ratios across profitability, growth, returns, leverage, cash flow, per-share |
| **Valuation** | Five-year unlevered DCF with editable assumptions, bear/base/bull cases, sensitivity table |
| **Chart Studio** | Pick any line item or ratio, style it, export PNG / SVG / CSV |
| **Filings** | Recent 10-K / 10-Q / 8-K with direct EDGAR links |

## Data sources

**Financials — SEC EDGAR XBRL `companyfacts`.** Free, no key, no rate tier beyond the fair-access
limit (which the client honors: descriptive User-Agent, requests serialized to ~9/sec).

Every figure is the value **as originally reported**. Where a period appears in several filings, the
earliest-filed version wins, so later restatements don't silently rewrite history. Each cell carries
its XBRL tag, source form, and filing date — hover any number in the statement tables to see them.

**Prices — Yahoo Finance chart endpoint.** No key required, split-adjusted, end-of-day. This endpoint
is undocumented and unversioned, so prices are treated as strictly supplementary: every page renders
without them. Swapping in a keyed provider means rewriting only `fetchPrices` in `lib/prices.ts`.

**Not included:** analyst estimates and consensus figures. No free source exists for them; that's a
genuine paywall (~$50/mo minimum), not an oversight.

## How the hard parts work

XBRL is messier than it looks. Three things this handles that naive implementations get wrong:

**Fiscal-year labeling.** A fact's `fy`/`fp` fields describe *the filing it appeared in*, not the
period it covers — Rivian's first 10-K stamps `fy=2021` on its 2019 and 2020 comparatives too.
Periods are therefore discovered from actual `start`/`end` dates, and a filer's fiscal-year
designation is adopted only from the filing that period is the subject of. That's what makes NVIDIA's
year ending January 2024 read as fiscal 2024 (NVIDIA's own name for it) while Target's year ending
February 2024 reads as fiscal 2023 (Target's).

**Quarterly cash flow.** Filers report cash flow cumulatively from the fiscal year start in each
10-Q, so the "Q2" figure is really H1. Quarters are recovered by differencing consecutive
year-to-date values. There is no fourth 10-Q, so Q4 is backed out of the annual total. The test suite
asserts that all four quarters add back to the reported year.

**Mixed-basis subtotals.** A subtotal is computed only when the filer tags it in *no* period. Costco
tags gross profit as net sales minus merchandise costs, excluding membership fees; filling its
untagged years with revenue minus cost of revenue would put a $3B step in the middle of the line. A
gap is honest, a mixed-basis series is not. Computed values are marked `*`.

## Charts

Colors come from a categorical palette validated for colorblind separation (adjacent-pair CVD
ΔE ≥ 8) in both light and dark. Hues are assigned by series and never recycled, so toggling a series
never repaints the others.

Series measured in different units are never put on a shared axis — the alignment between two scales
is arbitrary and invents correlations that aren't in the data. Selecting, say, revenue alongside
gross margin renders stacked small multiples inside one figure instead.

Export options: **PNG** at 3× (a 16:9 figure exports at 3840×2160), **SVG** vector for
Illustrator/Figma, **CSV** of the underlying data, and **Copy image** to paste directly into a slide.

## Valuation engine

`lib/valuation/` holds a pure, typed DCF engine that imports nothing from React:
`inputs.ts` turns normalized filings into an anchor and history-derived defaults, `dcf.ts` runs the
model, `scenarios.ts` seeds three independent cases, and `sensitivity.ts` reruns the engine per grid
cell. All rates are decimals, all money is absolute USD, and outflows are entered positive.

The engine returns a discriminated union rather than a number. A model missing its diluted share
count returns `{ ok: false, missing }` with no `result` field at all, so a missing input cannot be
read as zero anywhere downstream — the guarantee is enforced by the type system, not by callers
remembering to check. Terminal growth at or above WACC is treated the same way: a broken assumption,
not a number to clamp.

```bash
npx tsx scripts/verify-dcf-manually.ts AAPL
```

Rebuilds a company's model longhand with separate arithmetic and compares against the engine, so a
formula error surfaces as a mismatch rather than being reproduced identically on both sides.
`npx tsx scripts/check-valuation.ts` sweeps companies chosen to break it in different ways.

## Verifying the data

```bash
npx tsx scripts/check-data.ts
```

Fetches live filings and checks the normalized output against figures verified by hand from the
filings, plus a reconciliation asserting each fiscal year's quarters sum to its annual total. Pass a
ticker list to spot-check others: `npx tsx scripts/check-data.ts JPM COST BRK.B`.

## Architecture notes

- **No database.** Single user, and everything is derived from public filings. Responses are cached
  as JSON under `.cache/` (financials and prices for a day, the ticker directory for a week), written
  atomically, with stale entries served as a fallback when SEC is unreachable.
- **No separate backend.** Data loading happens in React Server Components; only search is a route
  handler. One `npm run dev` runs everything.
- **No auth.** Watchlist lives in `localStorage`.
- `_archive/` holds the previous implementation and is excluded from the build. Delete it when you no
  longer want it.

Financial data is sourced from SEC EDGAR and shown as reported. Not investment advice.
