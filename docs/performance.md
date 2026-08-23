# Performance baseline

Baseline date: 2026-08-17. Runtime: Next.js 16.3.1 production build on local Windows.
The representative company set is AAPL, MSFT, AMZN, ANET, AAOI, ETS, and COST.

## Commands

```bash
npm run bench:server
npm run build
npm run start
npm run bench:payload
npm run bench:payload:check
```

Pass a different production origin after the script name when the server is not on port 3000:

```bash
npm run bench:payload:check -- http://localhost:3010
```

`bench:payload:check` rejects development-mode Flight payloads and requires matching local production
client-reference manifests. It exits nonzero when a route, payload, JavaScript, or application client
boundary budget is exceeded.

## Measurement semantics

- **HTML** is the decoded document response in KiB. It includes the embedded RSC payload.
- **RSC** is the decoded React Server Components / Flight wire payload extracted from the document.
- **Initial JS** is the decoded JavaScript referenced by the initial document, including shared shell
  chunks. It is actual code bytes, not a module-reference count or compressed transfer estimate.
- **Incremental JS** removes chunks present on every company route for the same build. It isolates the
  route's additional initial JavaScript without pretending shared shell code is route-owned.
- **Flight refs** counts all serialized Flight pointer tokens. This is a protocol diagnostic, not a
  count of client components.
- **Client refs** counts references to Flight-declared client modules. Repeated references do not mean
  repeated client bundles.
- **App modules** matches production Flight module IDs to application-owned entries in Next's local
  client-reference manifest.
- **App boundaries** counts actual application component instances crossing from RSC into the client.
- **Headers ms / total ms** are local response timing observations. They include server work and local
  transport and are deliberately not budgeted.

The old `clientRefs` benchmark counted broad Flight pointer patterns, which made server-rendered table
cells look like thousands of client component instances. The separate Flight, module, and application
boundary measures prevent that category error.

## Route baseline

Values are mean / maximum across the seven representative companies. Payload and JavaScript values
are decoded KiB; response time is milliseconds from the same local production run and includes the
first-request cold start.

| Route | HTML | RSC | Initial JS | Incremental JS | App boundaries | Total ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Overview | 74.2 / 76.6 | 40.7 / 42.2 | 1148.1 / 1148.9 | 578.6 / 578.6 | 8 / 8 | 46 / 118 |
| Tear Sheet | 51.2 / 53.5 | 29.2 / 30.6 | 1170.7 / 1170.7 | 601.2 / 601.3 | 8 / 8 | 26 / 41 |
| Tear Sheet Builder | 51.4 / 54.0 | 22.0 / 23.9 | 1208.0 / 1208.0 | 638.5 / 638.7 | 5 / 5 | 27 / 33 |
| Presentation | 72.5 / 75.4 | 41.2 / 43.1 | 1171.2 / 1171.2 | 601.7 / 601.8 | 12 / 12 | 31 / 36 |
| Presentation Builder | 55.1 / 57.7 | 22.2 / 24.1 | 1227.3 / 1227.3 | 657.8 / 658.0 | 5 / 5 | 31 / 40 |
| Financials | 119.1 / 135.6 | 68.0 / 77.0 | 590.4 / 590.4 | 20.9 / 21.0 | 5 / 5 | 31 / 40 |
| Ratios | 106.9 / 118.0 | 57.2 / 63.1 | 590.4 / 590.4 | 20.9 / 21.0 | 5 / 5 | 27 / 36 |
| Capital | 64.2 / 74.0 | 34.9 / 40.3 | 590.4 / 590.4 | 20.9 / 21.0 | 5 / 5 | 24 / 39 |
| Valuation | 63.9 / 65.4 | 14.3 / 14.5 | 623.1 / 623.1 | 53.7 / 53.8 | 5 / 5 | 30 / 45 |
| Charts | 83.6 / 94.4 | 45.8 / 53.9 | 1175.1 / 1175.1 | 605.6 / 605.8 | 5 / 5 | 33 / 40 |
| Filings | 69.1 / 73.2 | 37.5 / 39.8 | 570.3 / 570.3 | 0.8 / 0.9 | 4 / 4 | 41 / 65 |

## Route budgets

Budgets apply to the maximum for any company in the fixed set. Large payloads carry roughly 20-30%
headroom over baseline. Small incremental-JS budgets use fixed headroom so a new chunk remains visible.
Application boundary budgets allow one additional boundary per route. Timing and raw reference-token
counts are observational because they are either noisy or coupled to React's wire protocol.

| Route | HTML | RSC | Initial JS | Incremental JS | App boundaries |
| --- | ---: | ---: | ---: | ---: | ---: |
| Overview | 85 | 48 | 1505 | 725 | 9 |
| Tear Sheet | 60 | 36 | 1280 | 640 | 10 |
| Tear Sheet Builder | 62 | 30 | 1310 | 670 | 7 |
| Presentation | 84 | 50 | 1280 | 630 | 12 |
| Presentation Builder | 65 | 30 | 1340 | 690 | 7 |
| Financials | 170 | 96 | 805 | 30 | 6 |
| Ratios | 138 | 74 | 805 | 30 | 6 |
| Capital | 95 | 52 | 805 | 30 | 6 |
| Valuation | 82 | 20 | 840 | 60 | 6 |
| Charts | 115 | 67 | 1540 | 760 | 6 |
| Filings | 92 | 51 | 785 | 15 | 5 |

## Server pipeline baseline

`bench:server` separates SEC JSON fetch, normalization, cached company loading, the server-rendered
ratio grid, one on-demand lineage lookup, Chart Studio catalog construction, DCF, and sensitivity.
Times below are milliseconds from the baseline run; they diagnose where time moved but are not gates.

| Ticker | SEC JSON MB | SEC fetch | Normalize | Load company | Ratio grid | Lineage | Studio | DCF | Sensitivity |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| AAPL | 3.8 | 197 | 498 | 10 | 6 | 1 | 14 | 4 | 3 |
| MSFT | 4.9 | 233 | 395 | 7 | 1 | 0 | 5 | 1 | 1 |
| AMZN | 4.5 | 99 | 430 | 6 | 2 | 0 | 7 | 0 | 1 |
| ANET | 3.0 | 60 | 293 | 22 | 4 | 1 | 7 | 1 | 1 |
| AAOI | 3.2 | 124 | 345 | 8 | 1 | 0 | 5 | 0 | 1 |
| ETS | 0.2 | 82 | 10 | 3 | 0 | 0 | 2 | 0 | 1 |
