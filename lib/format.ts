import type { MetricFormat } from "@/lib/metrics";
import type { CompanyAddress, CompanyProfile } from "@/lib/types";

export type ResearchValueFormat = MetricFormat | "shares";

/** Compact currency: 1.23B, 456.7M, 89.0K. Keeps statement tables scannable. */
export function formatCompact(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  const sign = value < 0 ? "−" : "";
  if (abs >= 1e12) return `${sign}${(abs / 1e12).toFixed(decimals)}T`;
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(decimals)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(decimals)}M`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(decimals)}K`;
  return `${sign}${abs.toFixed(decimals)}`;
}

export function formatCurrency(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `$${formatCompact(value, decimals)}`;
}

/**
 * Accounting presentation: negatives in parentheses rather than with a minus.
 *
 * Statement convention, and easier to scan down a column than a leading sign.
 * Reserved for statement tables; headline figures keep the plainer form.
 */
export function formatAccounting(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const magnitude = `$${formatCompact(Math.abs(value), decimals)}`;
  return value < 0 ? `(${magnitude})` : magnitude;
}

export function formatPercent(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${(value * 100).toFixed(decimals)}%`;
}

export function formatRatio(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return value.toFixed(decimals);
}

export function formatPrice(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `$${value.toFixed(2)}`;
}

export function formatMetric(value: number | null | undefined, format: MetricFormat): string {
  switch (format) {
    case "percent":
      return formatPercent(value);
    case "currency":
      return formatCurrency(value);
    case "perShare":
      return formatPrice(value);
    case "multiple":
      return value === null || value === undefined || !Number.isFinite(value)
        ? "—"
        : `${value.toFixed(1)}×`;
    case "ratio":
    default:
      return formatRatio(value);
  }
}

/** Shares and EPS need plain formatting rather than the compact currency scale. */
export function formatLineItem(
  value: number | null | undefined,
  unit?: "USD" | "shares" | "USD/shares",
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  if (unit === "USD/shares") return value < 0 ? `($${Math.abs(value).toFixed(2)})` : `$${value.toFixed(2)}`;
  if (unit === "shares") return formatCompact(value, 2);
  // Statement lines use accounting negatives; a parenthesised figure scans
  // faster down a column than a leading sign.
  return formatAccounting(value);
}

export function formatDate(iso: string | undefined): string {
  if (!iso) return "—";
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** Shared compact formatting contract for Tear Sheet and Presentation values. */
export function formatResearchValue(
  value: number | null | undefined,
  format: ResearchValueFormat,
): string {
  if (format === "currency") return formatCurrency(value, 1);
  if (format === "shares") return formatCompact(value, 1);
  return formatMetric(value, format);
}

export function formatFiscalYearEnd(value: string | undefined): string | null {
  if (!value || !/^\d{4}$/.test(value)) return value ?? null;
  return `${value.slice(0, 2)}/${value.slice(2)}`;
}

export function formatIncorporation(
  profile: Pick<CompanyProfile, "stateOfIncorporation" | "stateOfIncorporationDescription">,
): string | null {
  const code = profile.stateOfIncorporation;
  const description = profile.stateOfIncorporationDescription;
  if (description && code && description !== code) return `${description} (${code})`;
  return description ?? code ?? null;
}

export function formatHeadquarters(address: CompanyAddress | undefined): string | null {
  if (!address) return null;
  const region =
    address.stateOrCountryDescription &&
    address.stateOrCountryDescription !== address.stateOrCountry
      ? address.stateOrCountryDescription
      : address.stateOrCountry;
  const locality = [address.city, region].filter(Boolean).join(", ");
  const localityAndPostal = [locality || null, address.zipCode].filter(Boolean).join(" ");
  const value = [address.street1, address.street2, localityAndPostal || null, address.country]
    .filter(Boolean)
    .join(" · ");
  return value || null;
}

export function formatFormerNames(
  profile: Pick<CompanyProfile, "name" | "formerNames">,
  limit = 2,
): string | null {
  const current = profile.name.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const names = (profile.formerNames ?? [])
    .filter((former) => former.name.toUpperCase().replace(/[^A-Z0-9]/g, "") !== current)
    .slice(0, limit)
    .map((former) => {
      const year = former.to?.slice(0, 4);
      return year ? `${former.name} (until ${year})` : former.name;
    });
  return names.length ? names.join("; ") : null;
}
