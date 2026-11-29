import crypto from 'node:crypto';
import { closeShiftBlind } from '../domain/pos/engines/shiftEngine.ts';
import { createBalancedJournalEntry } from '../domain/pos/engines/accountingEngine.ts';
import type { Shift, PettyCashExpense, DenominationCount, Sale } from '../domain/pos/types/domain.ts';
import { PBOS_FIRESTORE_COLLECTIONS as C, PbosPersistenceError, type PbosPersistenceAdapter } from './pbos-firestore-store.ts';
import type { PbosBillRecord } from './pbos-internal-workflows.ts';
import { requirePaise, sumPaise, safeInteger } from './pbos-exact-money.ts';

function reject(code: string, message: string): never { throw new PbosPersistenceError(code, message, 409); }
function money(value: number) {
  if (!Number.isSafeInteger(value) || value < 0) throw new PbosPersistenceError('INVALID_PAISE', 'Use non-negative integer paise.', 422);
  return value;
}
export const cashierShiftKey = (outlet: string, uid: string, orgId = 0) => `active_${crypto.createHash('sha256').update(JSON.stringify([orgId, outlet, uid])).digest('hex')}`;
function organisation(adapter: PbosPersistenceAdapter, orgId?: number) {
  if (orgId === undefined && adapter.driverName === 'test_in_memory') return 0;
  if (!Number.isSafeInteger(orgId) || orgId! <= 0) throw new PbosPersistenceError('ORGANISATION_SCOPE_DENIED', 'Verified organisation required.', 403);
  return orgId!;
}
type StoredShift = Shift & { orgId: number; outletId: string; configuredPettyFloatPaise: number; ledgerRevision?: number; shiftId: string; cashierId: string; openingFloatPaise: number };
export function normalizeCanonicalShift(row: any): StoredShift {
  return { ...row, id: row.id || row.shiftId, branchId: row.branchId || row.outletId,
    cashierUid: row.cashierUid || row.cashierId, deviceId: row.deviceId || '',
    openingCashPaise: row.openingCashPaise ?? row.openingFloatPaise,
    expectedSalesCashPaise: row.expectedSalesCashPaise ?? row.expectedCashPaise,
    countedSalesCashPaise: row.countedSalesCashPaise ?? row.countedCashPaise,
    cashVariancePaise: row.cashVariancePaise ?? row.variancePaise,
    openingPettyCashPaise: row.openingPettyCashPaise ?? 0, configuredPettyFloatPaise: row.configuredPettyFloatPaise ?? 0 };
}
/** Cashier responses omit opening floats, expected balances and financial totals. */
export function blindShiftView(shift: StoredShift) {
  return { id: shift.id, shiftId: shift.id, outletId: shift.outletId, cashierUid: shift.cashierUid, status: shift.status,
    openedAt: shift.openedAt, ...(shift.closedAt ? { closedAt: shift.closedAt,
      cashVariancePaise: shift.cashVariancePaise, variancePaise: shift.cashVariancePaise, pettyCashVariancePaise: shift.pettyCashVariancePaise } : {}) };
}
export async function openCanonicalShift(adapter: PbosPersistenceAdapter, outletId: string, uid: string,
  input: { cashierUid: string; cashierName: string; deviceId: string; openingCashPaise: number; openingPettyCashPaise: number; configuredPettyFloatPaise: number }, orgId?: number) {
  const org = organisation(adapter, orgId);
  money(input.openingCashPaise); money(input.openingPettyCashPaise); money(input.configuredPettyFloatPaise);
  if (!input.cashierUid || !input.cashierName) reject('SHIFT_IDENTITY_REQUIRED', 'Choose the actual cashier.');
  const key = cashierShiftKey(outletId, input.cashierUid, org);
  return adapter.runTransaction(async tx => {
    const active = await tx.get(C.activeShifts, key);
    if (active) reject('SHIFT_ALREADY_OPEN', 'Cashier already has an open shift at this outlet.');
    const id = crypto.randomUUID();
    const shift: StoredShift = { id, shiftId: id, orgId: org, cashierId: input.cashierUid, openingFloatPaise: input.openingCashPaise, branchId: outletId, outletId, cashierUid: input.cashierUid,
      cashierName: input.cashierName, deviceId: input.deviceId, status: 'OPEN', openingCashPaise: input.openingCashPaise,
      openingPettyCashPaise: input.openingPettyCashPaise, configuredPettyFloatPaise: input.configuredPettyFloatPaise, openedAt: new Date().toISOString() };
    tx.create(C.shifts, shift.id, { ...shift, openedByUid: uid });
    tx.create(C.activeShifts, key, { orgId: org, outletId, shiftId: shift.id, cashierId: input.cashierUid, cashierUid: input.cashierUid });
    tx.set(C.posSettings, `${key}__shiftRequired`, { orgId: org, outletId, cashierUid: input.cashierUid, shiftRequired: true });
    return shift;
  });
}
export async function submitPettyExpense(adapter: PbosPersistenceAdapter, outletId: string, uid: string,
  input: { id: string; shiftId: string; category: string; payee: string; description: string; amountPaise: number }, orgId?: number) {
  const org = organisation(adapter, orgId);
  money(input.amountPaise);
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(input.id) || !input.amountPaise || !input.payee?.trim() || !input.description?.trim()) reject('INVALID_VOUCHER', 'Voucher requires a stable ID, payee, description and positive amount.');
  return adapter.runTransaction(async tx => {
    const raw = await tx.get<StoredShift>(C.shifts, input.shiftId);
    const shift = raw && normalizeCanonicalShift(raw);
    if (!shift || shift.orgId !== org || shift.outletId !== outletId || shift.cashierUid !== uid || shift.status !== 'OPEN') reject('SHIFT_SCOPE_DENIED', 'Use your open shift at this outlet.');
    const previous = await tx.get<PettyCashExpense & { outletId: string; orgId: number }>(C.pettyExpenses, input.id);
    if (previous) {
      if (previous.orgId !== org || previous.outletId !== outletId || previous.createdByUid !== uid || previous.shiftId !== input.shiftId || previous.amountPaise !== input.amountPaise || previous.description !== input.description || previous.payee !== input.payee) reject('VOUCHER_CONFLICT', 'Voucher ID already exists with different values.');
      return previous;
    }
    const expense: PettyCashExpense & { outletId: string; orgId: number } = { id: input.id, shiftId: input.shiftId, orgId: org,
      category: String(input.category || 'ADMIN').slice(0,80), payee: input.payee, description: input.description,
      amountPaise: input.amountPaise, branchId: outletId, outletId,
      voucherNumber: `PCV-${input.id}`, createdByUid: uid, createdByName: shift.cashierName,
      approvalStatus: 'PENDING', postedToDailyExpense: false, createdAt: new Date().toISOString() };
    tx.create(C.pettyExpenses, expense.id, expense);
    tx.set(C.shifts, shift.id, { ...shift, ledgerRevision: (shift.ledgerRevision || 0) + 1 });
    return expense;
  });
}
export async function decidePettyExpense(adapter: PbosPersistenceAdapter, outletId: string, uid: string, id: string, approve: boolean, orgId?: number) {
  const org = organisation(adapter, orgId);
  return adapter.runTransaction(async tx => {
    const expense = await tx.get<PettyCashExpense & { outletId: string; orgId: number }>(C.pettyExpenses, id);
    if (!expense || expense.orgId !== org || expense.outletId !== outletId) reject('VOUCHER_NOT_FOUND', 'Voucher not found at this outlet.');
    const status = approve ? 'APPROVED' : 'REJECTED';
    if (expense.approvalStatus !== 'PENDING') {
      if (expense.approvalStatus !== status) reject('VOUCHER_DECISION_CONFLICT', 'Voucher already decided.');
      return expense;
    }
    const raw = await tx.get<StoredShift>(C.shifts, expense.shiftId);
    const shift = raw && normalizeCanonicalShift(raw);
    if (!shift || shift.orgId !== org || shift.outletId !== outletId || shift.status !== 'OPEN') reject('SHIFT_CLOSED', 'Closed shift vouchers require separate reviewed correction.');
    const updated = { ...expense, approvalStatus: status as PettyCashExpense['approvalStatus'], approvedByUid: uid };
    if (approve) {
      const approved = (await tx.list<PettyCashExpense & { outletId: string; orgId: number }>(C.pettyExpenses, { field: 'shiftId', value: shift.id }))
        .filter(r => r.data.orgId === org && r.data.outletId === outletId && r.data.approvalStatus === 'APPROVED').reduce((sum, r) => sum + r.data.amountPaise, 0);
      if (approved + expense.amountPaise > shift.openingPettyCashPaise) reject('PETTY_FLOAT_EXCEEDED', 'Approved spending cannot exceed the actual opening petty float.');
      const journal = createBalancedJournalEntry({ id: `petty_${id}`, branchId: outletId, referenceId: expense.voucherNumber,
        narration: expense.description, postedBy: uid, lines: [
          { accountCode: '6700', accountName: 'Administrative petty expenses', debitPaise: expense.amountPaise, creditPaise: 0 },
          { accountCode: '1020', accountName: 'Petty Cash Imprest Float', debitPaise: 0, creditPaise: expense.amountPaise },
        ] });
      tx.create(C.journalEntries, journal.id, { ...journal, orgId: org, outletId });
      tx.create(C.pettyCashEntries, journal.id, { orgId: org, outletId, shiftId: shift.id, type: 'PETTY_EXPENSE',
        amountPaise: expense.amountPaise, sourceAccount: '1020', sourceVoucherId: id, journalId: journal.id,
        createdBy: uid, createdAt: journal.createdAt });
    }
    tx.set(C.pettyExpenses, id, updated);
    tx.set(C.shifts, shift.id, { ...shift, ledgerRevision: (shift.ledgerRevision || 0) + 1 });
    return updated;
  });
}
export async function closeCanonicalShift(adapter: PbosPersistenceAdapter, outletId: string, uid: string,
  input: { shiftId: string; denominations?: DenominationCount; aggregateCashPaise?: number; countedPettyCashPaise: number }, orgId?: number) {
  const org = organisation(adapter, orgId);
  const denominations = input.aggregateCashPaise !== undefined ? { 500: 0, 200: 0, 100: 0, 50: 0, 20: 0, 10: 0, coinsPaise: money(input.aggregateCashPaise) } : input.denominations;
  money(input.countedPettyCashPaise);
  if (!denominations) throw new PbosPersistenceError('INVALID_COUNT', 'Submit denomination counts or an explicit aggregate count.', 422);
  for (const key of ['500','200','100','50','20','10','coinsPaise'] as const) money(denominations[key]);
  return adapter.runTransaction(async tx => {
    const raw = await tx.get<StoredShift>(C.shifts, input.shiftId);
    const shift = raw && normalizeCanonicalShift(raw);
    if (!shift || shift.orgId !== org || shift.outletId !== outletId || shift.cashierUid !== uid) reject('SHIFT_SCOPE_DENIED', 'Only the assigned cashier may submit this blind count.');
    if (shift.status === 'CLOSED') return blindShiftView(shift);
    if (input.aggregateCashPaise !== undefined && shift.openingPettyCashPaise > 0) reject('PETTY_COUNT_REQUIRED', 'Use the full blind count form to submit petty cash as well.');
    const active = await tx.get(C.activeShifts, cashierShiftKey(outletId, uid, org));
    if (active?.shiftId !== shift.id) reject('SHIFT_CONFLICT', 'Active shift changed.');
    const bills = (await tx.list<PbosBillRecord>(C.bills, { field: 'outletId', value: outletId })).filter(r => r.data.orgId === org);
    if (bills.some(r => r.data.commercialSale?.shiftId === shift.id && r.data.paymentStatus !== 'confirmed')) reject('SHIFT_RECONCILIATION_REQUIRED', 'Resolve pending payments and refund cash attribution before closing this shift.');
    const expenses = (await tx.list<PettyCashExpense & { outletId: string; orgId: number }>(C.pettyExpenses, { field: 'shiftId', value: shift.id }))
      .filter(r => r.data.orgId === org && r.data.outletId === outletId).map(r => r.data);
    if (expenses.some(e => e.approvalStatus === 'PENDING')) reject('PENDING_PETTY_APPROVAL', 'Resolve pending vouchers before closing.');
    const sales = bills.map(r => r.data.commercialSale).filter((s): s is Sale => !!s && s.shiftId === shift.id && s.paymentStatus === 'PAID');
    const result = closeShiftBlind({ shift, salesInShift: sales, pettyExpensesInShift: expenses,
      configuredPettyFloatPaise: shift.configuredPettyFloatPaise, denominations: denominations!, countedPettyCashPaise: input.countedPettyCashPaise });
    // Approved vouchers already enter the original engine above; direct finance entries must not
    // disappear from the same drawer/float, nor may their expense be counted twice.
    const posted = (await tx.list<any>(C.pettyCashEntries, { field: 'shiftId', value: shift.id }))
      .map(r => r.data).filter(e => e.orgId === org && e.outletId === outletId && !e.sourceVoucherId);
    const transfers = posted.filter(e => e.type === 'REPLENISH_TRANSFER');
    const drawerTransfers = sumPaise(transfers.filter(e => e.sourceAccount === '1010').map(e => e.amountPaise));
    const pettyTransfers = sumPaise(transfers.map(e => e.amountPaise));
    const directExpenses = sumPaise(posted.filter(e => e.type === 'PETTY_EXPENSE').map(e => e.amountPaise));
    const drawerExpenses = (await tx.list<any>(C.dailyExpenses,{field:'shiftId',value:shift.id})).map(r=>r.data)
      .filter(e=>e.orgId===org && e.outletId===outletId && e.fundingAccountCode==='1010');
    const expectedCash = BigInt(result.closedShift.expectedSalesCashPaise!) - requirePaise(drawerTransfers) - requirePaise(sumPaise(drawerExpenses.map(e=>e.amountPaise)));
    const expectedPetty = BigInt(result.closedShift.expectedPettyCashPaise!) + requirePaise(pettyTransfers) - requirePaise(directExpenses);
    if (expectedCash < 0n || expectedPetty < 0n) reject('SHIFT_RECONCILIATION_REQUIRED', 'Posted transfers or expenses exceed the recorded shift funds.');
    result.closedShift.expectedSalesCashPaise = safeInteger(expectedCash);
    result.closedShift.expectedPettyCashPaise = safeInteger(expectedPetty);
    result.cashVariancePaise = safeInteger(BigInt(result.closedShift.countedSalesCashPaise!) - expectedCash);
    result.pettyCashVariancePaise = safeInteger(BigInt(input.countedPettyCashPaise) - expectedPetty);
    result.closedShift.cashVariancePaise = result.cashVariancePaise;
    result.closedShift.pettyCashVariancePaise = result.pettyCashVariancePaise;
    const target = Math.max(0, shift.configuredPettyFloatPaise - Number(expectedPetty));
    result.replenishmentPaise = Math.min(target, result.closedShift.countedSalesCashPaise!);
    result.pendingReplenishmentPaise = target - result.replenishmentPaise;
    result.closedShift.replenishmentPaise = result.replenishmentPaise;
    result.closedShift.pendingReplenishmentPaise = result.pendingReplenishmentPaise;
    for (const amount of [result.closedShift.countedSalesCashPaise!, result.replenishmentPaise]) money(amount);
    for (const [kind, variance, accountCode, accountName] of [
      ['sales', result.cashVariancePaise, '1010', 'Cash in Hand (Sales Drawer)'],
      ['petty', result.pettyCashVariancePaise, '1020', 'Petty Cash Imprest Float'],
    ] as const) {
      if (!variance) continue;
      const amount = money(Math.abs(variance));
      const journal = createBalancedJournalEntry({ id: `variance_${shift.id}_${kind}`, branchId: outletId, referenceId: shift.id,
        narration: `Blind ${kind} cash count variance`, postedBy: uid, lines: variance < 0 ? [
          { accountCode: '6900', accountName: 'Cash Shortage / Variance', debitPaise: amount, creditPaise: 0 },
          { accountCode, accountName, debitPaise: 0, creditPaise: amount },
        ] : [
          { accountCode, accountName, debitPaise: amount, creditPaise: 0 },
          { accountCode: '4900', accountName: 'Verified Cash Overages', debitPaise: 0, creditPaise: amount },
        ] });
      tx.create(C.journalEntries, journal.id, { ...journal, orgId: org, outletId });
    }
    if (result.replenishmentPaise > 0) {
      const journal = createBalancedJournalEntry({ id: `replenish_${shift.id}`, branchId: outletId, referenceId: shift.id,
        narration: 'Fixed petty cash replenishment (transfer)', postedBy: uid, lines: [
          { accountCode: '1020', accountName: 'Petty Cash Imprest Float', debitPaise: result.replenishmentPaise, creditPaise: 0 },
          { accountCode: '1010', accountName: 'Cash in Hand (Sales Drawer)', debitPaise: 0, creditPaise: result.replenishmentPaise },
        ] });
      tx.create(C.journalEntries, journal.id, { ...journal, orgId: org, outletId });
      tx.create(C.pettyCashEntries, journal.id, { orgId: org, outletId, shiftId: shift.id, type: 'REPLENISH_TRANSFER',
        amountPaise: result.replenishmentPaise, sourceAccount: '1010', journalId: journal.id,
        createdBy: uid, createdAt: journal.createdAt });
    }
    for (const expense of result.eligiblePettyExpenses) {
      tx.set(C.pettyExpenses, expense.id, { ...expense, postedToDailyExpense: true });
      tx.create(C.dailyExpenses, `petty_${expense.id}`, { ...expense, id: `petty_${expense.id}`, journalId: `petty_${expense.id}`, category: 'ADMIN', sourceRef: expense.voucherNumber, approvedBy: uid, orgId: org, outletId });
    }
    const closed = { ...result.closedShift, orgId: org, shiftId: shift.id, cashierId: shift.cashierUid, openingFloatPaise: shift.openingCashPaise, countedCashPaise: result.closedShift.countedSalesCashPaise,
      expectedCashPaise: result.closedShift.expectedSalesCashPaise, variancePaise: result.cashVariancePaise, outletId, configuredPettyFloatPaise: shift.configuredPettyFloatPaise };
    if (input.aggregateCashPaise !== undefined) delete closed.denominations;
    tx.set(C.shifts, shift.id, closed); tx.delete(C.activeShifts, cashierShiftKey(outletId, uid, org));
    tx.create(C.internalEvents, `shift_closed_${shift.id}`, { orgId: org, outletId, workflow: 'shift_closing_to_admin_report', status: 'pending', shiftId: shift.id, createdAt: closed.closedAt });
    return blindShiftView(closed);
  });
}
