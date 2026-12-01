import { describe, it, expect } from 'vitest';
import { calculatePosTotals } from '../src/domain/pos/engines/posEngine.ts';
import type { Product } from '../src/domain/pos/types/domain.ts';
import { hasPbosPermission, verifyOutletAccess, verifyOrganisationScope } from '../src/lib/pbos-rbac.ts';

describe('G1 pricing and authorization', () => {
  for (const gross of [10100, 3333, 100]) for (const rate of [5, 18]) {
    it('preserves inclusive gross ' + gross + ' at GST ' + rate, () => {
      const product = { id: 'g1', name: 'Coffee', tamilName: 'Coffee', pricePaise: gross, taxRatePercent: rate, taxInclusive: true, department: 'BEVERAGE' } as Product;
      const result = calculatePosTotals([{ product, qty: 1, selectedModifiers: [] }]);
      expect(result.subtotalPaise + result.taxPaise).toBe(gross);
      expect(Number.isSafeInteger(result.taxPaise)).toBe(true);
    });
  }
  it('restricts accountant and cashier permissions', () => {
    expect(hasPbosPermission('accountant', 'finance:reconcile')).toBe(true);
    expect(hasPbosPermission('accountant', 'settings:governance')).toBe(false);
    expect(hasPbosPermission('cashier', 'finance:reconcile')).toBe(false);
  });
  it('rejects unverified and foreign organisation outlets', () => {
    expect(verifyOrganisationScope({ verifiedOrganisationId: 1, requestedOrganisationId: 2 }).allowed).toBe(false);
    expect(verifyOutletAccess({ role: 'owner', requestedOutletId: 'foreign', authorizedOutletIds: [] }).allowed).toBe(false);
    expect(verifyOutletAccess({ role: 'accountant', requestedOutletId: 'foreign', assignedOutletIds: ['foreign'], authorizedOutletIds: ['local'] }).allowed).toBe(false);
  });
});
