/** Canonical bridge from equity value to enterprise value. */
export function equityToEnterpriseValue(input: {
  equityValue: number | null;
  netDebt: number | null;
  minorityInterest?: number | null;
}): number | null {
  const { equityValue, netDebt, minorityInterest = null } = input;
  if (
    equityValue === null ||
    netDebt === null ||
    !Number.isFinite(equityValue) ||
    !Number.isFinite(netDebt)
  ) return null;
  return equityValue + netDebt + (minorityInterest ?? 0);
}

/** Inverse of the canonical EV bridge, used by relative and intrinsic valuation. */
export function enterpriseToEquityValue(input: {
  enterpriseValue: number | null;
  netDebt: number | null;
  minorityInterest?: number | null;
}): number | null {
  const { enterpriseValue, netDebt, minorityInterest = null } = input;
  if (
    enterpriseValue === null ||
    netDebt === null ||
    !Number.isFinite(enterpriseValue) ||
    !Number.isFinite(netDebt)
  ) return null;
  return enterpriseValue - netDebt - (minorityInterest ?? 0);
}
