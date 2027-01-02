import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeRepeatVisitMetrics,
  computeFootfallConversionMetrics,
} from '../src/lib/customerIntelligence.ts';

test('computeRepeatVisitMetrics calculates repeat and redemption rates and fails closed on zero/invalid data', () => {
  const res = computeRepeatVisitMetrics({
    members: 120,
    redemptions: 20,
    customers: 80,
    returningCustomers: 32,
  });
  assert.equal(res.newCustomers, 48);
  assert.equal(res.repeatVisitRatePct, 40);
  assert.equal(res.redemptionRatePct, 25);

  const zeroCustomers = computeRepeatVisitMetrics({
    members: 10,
    redemptions: 0,
    customers: 0,
    returningCustomers: 0,
  });
  assert.equal(zeroCustomers.newCustomers, 0);
  assert.equal(zeroCustomers.repeatVisitRatePct, null);
  assert.equal(zeroCustomers.redemptionRatePct, null);

  assert.deepEqual(computeRepeatVisitMetrics(null), {
    newCustomers: null,
    repeatVisitRatePct: null,
    redemptionRatePct: null,
  });
  // Invalid returningCustomers > customers fails closed
  assert.equal(
    computeRepeatVisitMetrics({ members: 1, redemptions: 0, customers: 5, returningCustomers: 6 }).repeatVisitRatePct,
    null
  );
});

test('computeFootfallConversionMetrics distinguishes bills from unique buyers and fails closed on missing footfall', () => {
  const fullIdentified = computeFootfallConversionMetrics({
    grossVerifiedBills: 60,
    receiptConsentedBills: 60,
    unidentifiedBills: 0,
    distinctConsentedContacts: 40,
    visitorFootfall: 100,
  });
  assert.equal(fullIdentified.identifiedBillSharePct, 100);
  assert.equal(fullIdentified.billsPerUniqueBuyer, 1.5);
  assert.equal(fullIdentified.visitorToBillConversionPct, 60);

  // Unidentified bills prevent attributing bills-per-unique-buyer across the whole day
  const partial = computeFootfallConversionMetrics({
    grossVerifiedBills: 100,
    receiptConsentedBills: 60,
    unidentifiedBills: 40,
    distinctConsentedContacts: 50,
    visitorFootfall: null,
  });
  assert.equal(partial.identifiedBillSharePct, 60);
  assert.equal(partial.billsPerUniqueBuyer, null);
  assert.equal(partial.visitorToBillConversionPct, null);
});
