# Financial Analysis Platform

An institutional-style equity research workspace built from SEC EDGAR/XBRL data. It turns canonical
financial statements into traceable analysis, valuation work, printable tear sheets, and structured
presentation decks without maintaining a separate database or financial-calculation layer in the UI.

## Live Demo

Public deployment is intentionally left to the repository owner because it requires a real monitored
SEC contact email and access to the target hosting account. The release candidate is designed for
Vercel Hobby and can be deployed by following [`docs/deployment.md`](docs/deployment.md).

## Overview

Public filing data is broad but inconsistent across issuers, fiscal calendars, and XBRL taxonomies.
This project resolves those filings into one canonical model so every screen, chart, valuation, and
export uses the same financial definitions while preserving the path back to the source filing.

## Features

- Company Overview with market context, growth, profitability, balance sheet, valuation, capital
  allocation, share-count trends, historical charts, and deterministic research signals
- Ten annual or twelve quarterly periods across the income statement, balance sheet, and cash flow
- Canonical ratios, capital-allocation analysis, and a five-year bear/base/bull unlevered DCF
- Chart Studio with PNG, SVG, CSV, and clipboard exports
- Filing history with direct SEC EDGAR links and delegated source-detail interactions
- One-page static and configurable research tear sheets with print-readiness checks
- Static and configurable presentation decks with structured slide selection and print/PDF output
- Local watchlist and presentation preferences with no account required

## Architecture

```text
SEC EDGAR / market data
          |
          v
Canonical normalized financial model
          |
          +--> metrics / ratios / DCF / capital allocation / share analysis
          |
          v
CompanyOverview
          |
          +--> Company pages
          +--> TearSheetData --> configured Tear Sheet
          +--> PresentationData --> configured Presentation
```

React Server Components resolve issuer data and perform financial composition. Client components are
limited to interactions such as search, source details, chart rendering, configuration, and export.
The tear sheet and presentation layers select and format canonical outputs; they do not duplicate
financial formulas.

## Missing Is Not Zero

An unavailable fact is never silently rendered as `$0`, `0.0%`, `NaN`, `undefined`, or `null`.
Canonical engines preserve missingness, reject invalid denominators, and distinguish known zero from
unreported data. Tables and presentation views use a consistent unavailable-state convention.

## Financial Data Architecture

SEC `companyfacts` observations are normalized by actual fiscal periods rather than trusting filing
labels alone. Quarterly cash flow is derived from cumulative year-to-date observations, and a fourth
quarter may be backed out from the annual total. Computed subtotals are used only when doing so does
not mix reporting bases. Split-adjusted analytical series remain distinct from as-reported statement
values.

The service uses bounded SEC concurrency, a descriptive User-Agent, request timeouts, `Retry-After`
handling, single-flight request deduplication, the Next.js data cache, and bounded local stale
fallbacks. Market prices are supplementary; financial pages remain usable when market data is
unavailable.

## Provenance

Important financial values retain their XBRL concept, form, fiscal period, filed date, and accession
metadata. Web views use a delegated source interaction so provenance remains available without
turning every table cell into a separate client component. Exported documents retain compact source
and methodology disclosure.

## Valuation

`lib/valuation/` contains a pure, typed DCF engine. Invalid or incomplete inputs return a
discriminated unavailable result rather than a fabricated number. Standard industrial DCF and
capital-structure multiples are withheld for unsuitable issuers such as banks, while REIT limitations
remain visible. The model is illustrative research tooling, not an investment recommendation.

## Presentation Tools

The Tear Sheet Builder and Presentation Builder are constrained research-layout tools. Users select
approved sections, metrics, charts, periods, scenarios, and density modes while the system preserves
deterministic ordering, source disclosure, print readiness, and issuer-specific restrictions. They do
not provide free-form positioning, arbitrary formulas, or raw XBRL selection.

## Reliability And Performance

- Daily financial and price caching; weekly ticker-directory caching
- One-week bounded stale fallback for issuer data; 30-day fallback for the ticker directory
- Shared in-process work deduplication and deployment-level Next.js data caching
- Route-specific HTML, Flight, JavaScript, and client-boundary regression budgets
- Sanitized public errors and explicit stale-data disclosure
- Security headers, bounded API inputs, and no client-side secrets

Run `npm run bench:payload:check -- http://localhost:3000` against a production server to enforce the
current budgets. Measurement semantics and the latest baseline are in
[`docs/performance.md`](docs/performance.md).

## Technology

Next.js 16, React 19, TypeScript, Tailwind CSS 4, Apache ECharts, Node's test runner, and SEC EDGAR
JSON APIs. Node.js 20.9 or newer is required.

## Data Limitations

- SEC taxonomy and filer practices vary, so sparse or nonstandard issuers can have unavailable lines.
- Market prices use an undocumented Yahoo Finance chart endpoint and are treated as supplementary.
- The platform does not currently provide analyst consensus, employee data, management profiles,
  segment revenue, or geographic revenue.
- Financial institutions and REITs intentionally omit analyses that are not economically appropriate.
- Local cached data is a resilience mechanism, not a substitute for monitoring upstream sources.

## Local Development

```bash
npm install
cp .env.example .env.local
npm run dev
```

Set `SEC_CONTACT_EMAIL` in `.env.local` to a real monitored address before production use, then open
`http://localhost:3000`. The development fallback identity is not accepted in production.

Release checks:

```bash
npm run lint
npm test
npm run build
npm run start
npm run bench:payload:check -- http://localhost:3000
```

See [`docs/deployment.md`](docs/deployment.md) for the public deployment checklist, cache behavior,
environment variables, and post-deploy verification.

## Disclaimer

Financial data is sourced primarily from SEC EDGAR and shown as reported unless identified as a
derived analytical value. Market data may be delayed or unavailable. This project is for research and
demonstration purposes only and is not investment advice.
