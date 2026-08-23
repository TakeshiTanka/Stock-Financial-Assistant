# Deployment Guide

## Recommended Target

Vercel Hobby is the recommended target for a personal portfolio deployment. It supports the Next.js
runtime and persistent framework data cache used by this application without requiring paid
infrastructure. Review Vercel's current plan terms before using the project commercially.

## Required Environment

| Variable | Required | Purpose |
| --- | --- | --- |
| `SEC_CONTACT_EMAIL` | Production | Real monitored contact included in the SEC User-Agent |
| `NEXT_PUBLIC_SITE_URL` | Recommended | Canonical HTTPS origin for social metadata on non-Vercel hosts |
| `RESEARCH_CACHE_DIR` | Optional | Local cache location for long-lived, writable hosts |

Do not expose `SEC_CONTACT_EMAIL` with a `NEXT_PUBLIC_` prefix. The application fails closed in
production when the contact is missing rather than sending anonymous SEC requests.

## Cache Model

1. The Next.js data cache stores normalized financials and prices for one day and the ticker
   directory for one week. On Vercel, this is the durable cross-request cache.
2. A process-local single-flight layer coalesces concurrent requests for the same issuer.
3. A filesystem cache provides atomic local persistence and bounded stale fallback: one week for
   financials/prices and 30 days for the ticker directory.
4. Serverless filesystems are ephemeral. On Vercel the filesystem layer is only opportunistic; the
   framework data cache is the durable layer. No paid database or Redis service is required.

## Vercel Deployment

1. Publish a clean repository tree. If this project is made public, create a fresh repository or
   squash the release tree because the development history contained obsolete personal contact
   metadata in a removed archive.
2. Import the repository into Vercel and keep the detected framework preset as Next.js.
3. Use Node.js 20 or newer. The package manifest enforces Node.js 20.9 or newer.
4. Add `SEC_CONTACT_EMAIL` for Production, Preview, and Development environments using a monitored
   project or owner address.
5. Add `NEXT_PUBLIC_SITE_URL` with the canonical custom-domain origin when one is used. Vercel's
   automatic deployment host is used when this value is omitted.
6. Deploy with the default `npm run build` command and Next.js output settings.
7. Configure the production domain and enable host-level HSTS after HTTPS and subdomains are verified.
8. Run the post-deploy checks below against both the generated Vercel URL and the custom domain.

## Other Hosts

A long-lived Node host can run `npm run build` followed by `npm run start`. Give the process a writable
cache path through `RESEARCH_CACHE_DIR` and retain it between releases. Serverless hosts must support
the Next.js Node runtime and durable framework caching; otherwise repeated cold instances can consume
the SEC request allowance unnecessarily.

## Post-Deploy Checks

- Search for `AAPL` and open Overview, Financials, Valuation, Chart Studio, Tear Sheet, and Presentation.
- Validate a sparse issuer (`AAOI`), short-history issuer (`ETS`), bank (`JPM`), and REIT (`O`).
- Confirm unavailable values are dashes, not zeros or JavaScript artifacts.
- Open a provenance detail and a direct SEC filing link.
- Generate one Tear Sheet and one Presentation print preview only after the readiness indicator passes.
- Confirm `/api/search?q=AAPL` and `/api/provenance?...` return sanitized failures for invalid input.
- Inspect response headers for CSP frame protection, `nosniff`, referrer policy, and permissions policy.
- Review server logs for SEC throttling, timeouts, stale fallback, and upstream market-data failures.
- Run `npm run bench:payload:check -- https://your-domain.example` from a matching local build when
  validating deployment payloads.

## Operations

- Keep the SEC contact mailbox monitored and update it when project ownership changes.
- Review dependency advisories before each public release with `npm audit` and `npm audit --omit=dev`.
- Re-run TypeScript, lint, tests, production build, payload budgets, and browser smoke tests after each
  dependency update.
- Treat repeated stale-data banners or SEC cooldown events as an operational incident rather than
  extending stale windows indefinitely.
