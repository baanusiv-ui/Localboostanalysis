import { PBOS_FIRESTORE_COLLECTIONS as C, PbosPersistenceError, type PbosPersistenceAdapter } from './pbos-firestore-store.ts';
import { requirePaise } from './pbos-exact-money.ts';
import { assertFinanceScope, sameScope, type FinanceContext } from './pbos-finance-scope.ts';
import { openCanonicalShift, closeCanonicalShift, blindShiftView, normalizeCanonicalShift } from './pbos-shift-accounting.ts';

/** Compatibility API over the same canonical shift records; no independent shift ledger. */
export async function openCashierShift(a: PbosPersistenceAdapter, c: FinanceContext, openingFloatPaise: number) {
  assertFinanceScope(c, ['cashier', 'owner', 'manager']); requirePaise(openingFloatPaise);
  const shift = await openCanonicalShift(a, c.outletId, c.uid, { cashierUid: c.uid, cashierName: c.uid,
    deviceId: '', openingCashPaise: openingFloatPaise, openingPettyCashPaise: 0, configuredPettyFloatPaise: 0 }, c.orgId);
  return c.role.toLowerCase() === 'cashier' ? blindShiftView(shift) : shift;
}
export async function getCashierShift(a: PbosPersistenceAdapter, c: FinanceContext, id: string) {
  assertFinanceScope(c, ['cashier', 'owner', 'manager', 'accountant']);
  const row = await a.getDoc<any>(C.cashierShifts, id);
  if (!sameScope(row, c) || !['OPEN', 'CLOSED'].includes(row?.status)) throw new PbosPersistenceError('SHIFT_NOT_FOUND', 'Shift not found', 404);
  const shift = normalizeCanonicalShift(row);
  if (c.role.toLowerCase() === 'cashier' && shift.cashierUid !== c.uid) throw new PbosPersistenceError('SHIFT_NOT_FOUND', 'Shift not found', 404);
  return c.role.toLowerCase() === 'cashier' ? blindShiftView(shift) : shift;
}
export async function closeCashierShift(a: PbosPersistenceAdapter, c: FinanceContext, id: string, countedCashPaise: number) {
  assertFinanceScope(c, ['cashier', 'owner', 'manager']); requirePaise(countedCashPaise);
  return closeCanonicalShift(a, c.outletId, c.uid, { shiftId: id, aggregateCashPaise: countedCashPaise,
    countedPettyCashPaise: 0 }, c.orgId);
}

/** Full denomination-count compatibility interface. All callers must provide verified scope. */
export async function closeShift(a: PbosPersistenceAdapter, c: FinanceContext, input: {
  shiftId: string; denominations: import('../domain/pos/types/domain.ts').DenominationCount; countedPettyCashPaise: number;
}) {
  assertFinanceScope(c, ['cashier', 'owner', 'manager']);
  return closeCanonicalShift(a, c.outletId, c.uid, input, c.orgId);
}

export async function openShift(a: PbosPersistenceAdapter, c: FinanceContext, input: {
  cashierUid: string; cashierName: string; deviceId: string; openingCashPaise: number;
  openingPettyCashPaise: number; configuredPettyFloatPaise: number;
}) {
  assertFinanceScope(c, ['cashier', 'owner', 'manager']);
  if (c.role.toLowerCase() === 'cashier' && input.cashierUid !== c.uid)
    throw new PbosPersistenceError('SHIFT_SCOPE_DENIED', 'Cashier may open only their own shift', 403);
  const shift = await openCanonicalShift(a, c.outletId, c.uid, input, c.orgId);
  return c.role.toLowerCase() === 'cashier' ? blindShiftView(shift) : shift;
}
