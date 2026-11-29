import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePosTotals, validateSplitPayments } from '../src/domain/pos/engines/posEngine.ts';
import { hasPbosPermission, canViewRestrictedFinancials } from '../src/lib/pbos-rbac.ts';
import type { Product } from '../src/domain/pos/types/domain.ts';

test('inclusive GST and split tender retain exact paise', () => {
  const product = { id: 'g1', name: 'Coffee', tamilName: 'Coffee', pricePaise: 10500, taxRatePercent: 5, taxInclusive: true, department: 'BEVERAGE' } as Product;
  const totals = calculatePosTotals([{ product, qty: 1, selectedModifiers: [] }]);
  assert.equal(totals.subtotalPaise, 10000);
  assert.equal(totals.taxPaise, 500);
  assert.equal(totals.totalPaise, 10500);
  assert.equal(validateSplitPayments(totals.totalPaise, [{ method: 'CASH', amountPaise: 5000 }, { method: 'UPI', amountPaise: 5500 }]).paidPaise, 10500);
});
test('cashier and kitchen cannot access restricted finance', () => {
  for (const role of ['cashier', 'kitchen_staff']) {
    assert.equal(canViewRestrictedFinancials(role), false);
    assert.equal(hasPbosPermission(role, 'finance:reconcile'), false);
  }
  assert.equal(hasPbosPermission('cashier', 'staff_operations:shift_close'), true);
});
