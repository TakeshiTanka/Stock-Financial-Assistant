import type { CompanyProfile } from "@/lib/types";

/**
 * Company-type classification and DCF applicability.
 *
 * The previous rule treated every SIC code from 6000 to 6799 as one homogeneous
 * "financial" category, which put REITs in the same bucket as banks. They are
 * not comparable: a bank's borrowing is raw material, so an unlevered
 * enterprise-value DCF is conceptually wrong, whereas a REIT does generate
 * property-level operating cash flow and a DCF is defensible with care — it is
 * simply not how the asset class is normally valued.
 *
 * Classification lives here rather than in a component so the same judgement
 * drives the engine's warnings, the UI, and any future screener.
 */

export type CompanyType =
  | "operating"
  | "bank"
  | "insurance"
  | "reit"
  | "brokerDealer"
  | "otherFinancial"
  | "unknown";

/**
 * How much to trust a standard unlevered DCF for this company type.
 *
 * - `appropriate`: the standard model is the right instrument.
 * - `caution`: the mechanics are valid but the convention differs, or a
 *   different measure is normally preferred.
 * - `generallyInappropriate`: the model's premise does not hold; output may be
 *   arithmetically correct and still meaningless.
 */
export type DcfApplicability = "appropriate" | "caution" | "generallyInappropriate";

export interface CompanyClassification {
  type: CompanyType;
  label: string;
  dcfApplicability: DcfApplicability;
  /** Why this type carries that applicability, in analyst terms. */
  rationale: string;
  /** Measures an analyst would normally reach for instead, when applicable. */
  preferredMethods: string[];
  /** How the type was determined, so a misclassification can be traced. */
  basis: string;
}

/**
 * SIC ranges, narrowest first. Order matters: 6798 (REITs) sits inside the
 * broad 6500–6799 real estate block and must be tested before it.
 */
const SIC_RULES: Array<{ min: number; max: number; type: CompanyType }> = [
  { min: 6798, max: 6798, type: "reit" },
  { min: 6035, max: 6036, type: "bank" },
  { min: 6020, max: 6022, type: "bank" },
  { min: 6199, max: 6199, type: "brokerDealer" },
  { min: 6200, max: 6299, type: "brokerDealer" },
  { min: 6300, max: 6411, type: "insurance" },
  { min: 6000, max: 6099, type: "bank" },
  { min: 6100, max: 6163, type: "otherFinancial" },
  { min: 6500, max: 6552, type: "otherFinancial" },
  { min: 6700, max: 6799, type: "otherFinancial" },
];

const PROFILES: Record<CompanyType, Omit<CompanyClassification, "basis">> = {
  operating: {
    type: "operating",
    label: "Operating company",
    dcfApplicability: "appropriate",
    rationale: "Generates operating cash flow from productive assets, which is what an unlevered DCF is designed to value.",
    preferredMethods: [],
  },
  bank: {
    type: "bank",
    label: "Bank",
    dcfApplicability: "generallyInappropriate",
    rationale:
      "For a bank, debt is raw material rather than financing, so enterprise value has no clean meaning and capital expenditure is not a driver of value. Reported filings also omit operating income and capex entirely.",
    preferredMethods: ["Dividend discount model", "Excess returns / residual income", "Price to tangible book"],
  },
  insurance: {
    type: "insurance",
    label: "Insurance company",
    dcfApplicability: "generallyInappropriate",
    rationale:
      "Float and reserves make the capital structure inseparable from operations, so an unlevered free cash flow bridge does not describe the economics.",
    preferredMethods: ["Embedded value", "Price to book", "Excess returns"],
  },
  reit: {
    type: "reit",
    label: "REIT",
    dcfApplicability: "caution",
    rationale:
      "Property cash flows are real and discountable, but depreciation overwhelms net income and the sector is conventionally valued on funds from operations or asset value rather than on unlevered free cash flow.",
    preferredMethods: ["FFO / AFFO multiples", "Net asset value", "Capitalization rate on net operating income"],
  },
  brokerDealer: {
    type: "brokerDealer",
    label: "Broker / dealer",
    dcfApplicability: "generallyInappropriate",
    rationale:
      "Balance sheet leverage is an operating input, so the enterprise-value framing does not separate financing from operations.",
    preferredMethods: ["Price to book", "Return on equity based models"],
  },
  otherFinancial: {
    type: "otherFinancial",
    label: "Financial company",
    dcfApplicability: "caution",
    rationale:
      "Financial business models often blend financing and operations, which weakens the assumptions behind an unlevered DCF.",
    preferredMethods: ["Price to book", "Dividend discount model"],
  },
  unknown: {
    type: "unknown",
    label: "Unclassified",
    dcfApplicability: "caution",
    rationale: "No industry classification was available, so DCF suitability could not be assessed.",
    preferredMethods: [],
  },
};

/**
 * Classify from the filer's own SEC metadata.
 *
 * SIC is currently the only industry signal in the dataset. The function takes
 * the whole profile rather than a bare code so a richer sector field can be
 * consulted first when one becomes available, without changing callers.
 */
export function classifyCompany(profile: CompanyProfile): CompanyClassification {
  const sic = Number(profile.sic);

  if (!Number.isFinite(sic)) {
    return { ...PROFILES.unknown, basis: "no SIC code reported" };
  }

  const rule = SIC_RULES.find((r) => sic >= r.min && sic <= r.max);
  if (!rule) {
    return { ...PROFILES.operating, basis: `SIC ${sic} (${profile.sicDescription ?? "non-financial"})` };
  }

  return {
    ...PROFILES[rule.type],
    basis: `SIC ${sic} (${profile.sicDescription ?? PROFILES[rule.type].label})`,
  };
}

export function applicabilityLabel(applicability: DcfApplicability): string {
  switch (applicability) {
    case "appropriate":
      return "Appropriate";
    case "caution":
      return "Use with caution";
    case "generallyInappropriate":
      return "Generally inappropriate";
  }
}
