# Comparable Companies Financial Semantics

Phase 6A is a current trading-comps analysis. It combines the latest observed
market data with each issuer's latest completed fiscal-year accounting data. It
does not claim point-in-time alignment and does not calculate TTM or forward
estimates.

## Canonical Inputs

| Metric | Definition and basis | Canonical source | Missing behavior |
| --- | --- | --- | --- |
| Price | Latest observed close; market date displayed | `CompanyOverview.market.price` | Missing |
| Market capitalization | Price x canonical split-aligned point-in-time shares | `CompanyOverview.market.marketCap` | Missing if price or shares is missing |
| Enterprise value | Market cap + canonical aggregate debt - cash and investments + noncontrolling interests | `CompanyOverview.market.enterpriseValue` | Missing if EV cannot be resolved; withheld for financial institutions |
| Revenue | Latest completed fiscal year | `CompanyOverview.financial.revenue` | Missing |
| EBITDA | Operating income + depreciation and amortization, both required; latest completed fiscal year | Canonical `ebitda` metric consumed through Overview | Missing if either component is missing; industrial use only |
| EBIT | Operating income; latest completed fiscal year | `CompanyOverview.history.operatingIncome` | Missing; industrial use only |
| Net income | Latest completed fiscal year | `CompanyOverview.financial.netIncome` | Missing |
| Diluted EPS | Split-adjusted latest fiscal-year diluted EPS | `CompanyOverview.history.dilutedEps` | Missing |
| Free cash flow | Operating cash flow - canonical capital expenditure; latest completed fiscal year | `CompanyOverview.financial.freeCashFlow` | Missing if either component is missing; industrial use only |
| Net debt | Canonical aggregate debt - cash and investments; latest balance-sheet date | `CompanyOverview.financial.netDebt` | Missing if debt or cash is unresolved; negative means net cash |
| Diluted shares | Split-adjusted latest fiscal-year diluted weighted-average shares | `CompanyOverview.financial.dilutedShares` | Missing; distinct from point-in-time shares |

Growth and profitability values are selected from the existing Overview and
canonical metric engines. They are latest-fiscal-year observations. A missing
prior period remains missing and is never converted to zero.

## Valuation States

- **Valid**: all required inputs exist, are finite, and meet the metric's
  economic denominator rules.
- **Missing**: a canonical input is unavailable.
- **NM**: inputs exist but a multiple has no useful interpretation, such as
  negative EBITDA, zero diluted EPS, or negative free cash flow for P/FCF.
- **N/A**: the metric is inappropriate for the issuer type.

FCF yield intentionally remains signed when FCF is negative. This preserves the
cash-burn observation without presenting a nonsensical negative P/FCF multiple.

## Multiple Definitions

- EV / Revenue = current enterprise value / latest FY revenue
- EV / EBITDA = current enterprise value / positive latest FY EBITDA
- EV / EBIT = current enterprise value / positive latest FY operating income
- P / E = current price / positive split-adjusted latest FY diluted EPS
- P / FCF = current market capitalization / positive latest FY free cash flow
- FCF Yield = latest FY free cash flow / positive current market capitalization
- Net Debt / EBITDA = latest balance-sheet net debt / positive latest FY EBITDA

Peer statistics exclude the target and every missing, NM, N/A, and non-finite
observation. Two valid observations are the minimum: two is labeled weak, three
or four adequate, and five or more strong. Quartiles require four observations.

## Implied Valuation

Enterprise-value methods:

1. Selected peer multiple x target latest-FY denominator = implied EV.
2. Implied EV - canonical net debt - noncontrolling interests = implied equity value.
3. Implied equity value / split-adjusted diluted weighted-average shares = implied share price.

P/E uses the same per-share basis directly: selected P/E x split-adjusted
diluted EPS = implied share price. P/FCF first produces implied equity value,
then divides by diluted weighted-average shares. Upside/downside is implied share
price / current price - 1 and is presented as valuation evidence, not a rating.

## Issuer Applicability

Banks, insurers, broker/dealers, and other financial institutions retain valid
equity measures such as P/E but do not receive industrial EV, leverage, EBITDA,
or FCF analysis. REITs retain supported current market and EV/revenue measures,
but industrial EBITDA, EBIT, FCF, and leverage metrics are withheld because
canonical FFO/AFFO is not available. Mixed peer groups are retained and warned;
applicability is evaluated separately for every company.
