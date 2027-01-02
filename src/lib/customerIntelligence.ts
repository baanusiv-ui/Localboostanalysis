/** Phase 3 privacy-safe customer intelligence & footfall conversion calculations.
 * Consumes ONLY already-validated aggregate outputs from existing modules:
 *   - loyalty-summary.mjs (members, redemptions, customers, returningCustomers)
 *   - pos-customer-receipt-coverage.mjs (grossVerifiedBills, receiptConsentedBills, unidentifiedBills, distinctConsentedContacts)
 *   - SmartConnect verified visitor footfall aggregate (nullable when unavailable)
 * Zero PII, zero duplicate pipelines, missing data always returns null (never zero).
 */
const isNonNegInt = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

export function computeRepeatVisitMetrics(
  loyalty: {
    members: number;
    redemptions: number;
    customers: number;
    returningCustomers: number;
  } | null
) {
  if (
    !loyalty ||
    !isNonNegInt(loyalty.members) ||
    !isNonNegInt(loyalty.redemptions) ||
    !isNonNegInt(loyalty.customers) ||
    !isNonNegInt(loyalty.returningCustomers) ||
    loyalty.returningCustomers > loyalty.customers
  ) {
    return {
      newCustomers: null,
      repeatVisitRatePct: null,
      redemptionRatePct: null,
    };
  }
  const newCustomers = loyalty.customers - loyalty.returningCustomers;
  const repeatVisitRatePct =
    loyalty.customers > 0 ? (loyalty.returningCustomers / loyalty.customers) * 100 : null;
  const redemptionRatePct =
    loyalty.customers > 0 ? (loyalty.redemptions / loyalty.customers) * 100 : null;
  return { newCustomers, repeatVisitRatePct, redemptionRatePct };
}

export function computeFootfallConversionMetrics(input: {
  grossVerifiedBills: number | null;
  receiptConsentedBills: number | null;
  unidentifiedBills: number | null;
  distinctConsentedContacts: number | null;
  visitorFootfall: number | null;
}) {
  const {
    grossVerifiedBills: bills,
    receiptConsentedBills: consentedBills,
    unidentifiedBills: unidentified,
    distinctConsentedContacts: uniqueBuyers,
    visitorFootfall: footfall,
  } = input;

  const validCoverage =
    isNonNegInt(bills) &&
    isNonNegInt(consentedBills) &&
    isNonNegInt(unidentified) &&
    isNonNegInt(uniqueBuyers) &&
    consentedBills + unidentified === bills &&
    uniqueBuyers <= consentedBills;

  const identifiedBillSharePct =
    validCoverage && bills > 0 ? (consentedBills / bills) * 100 : null;

  // Distinguish bills from unique buyers strictly: only compute ratio when ALL bills are identified.
  const billsPerUniqueBuyer =
    validCoverage && unidentified === 0 && uniqueBuyers > 0
      ? bills / uniqueBuyers
      : null;

  const visitorToBillConversionPct =
    isNonNegInt(bills) && isNonNegInt(footfall) && footfall > 0
      ? (bills / footfall) * 100
      : null;

  return {
    identifiedBillSharePct,
    billsPerUniqueBuyer,
    visitorToBillConversionPct,
  };
}
