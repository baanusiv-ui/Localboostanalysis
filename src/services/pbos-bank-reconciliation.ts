import crypto from 'node:crypto';
import { createBalancedJournalEntry } from '../domain/pos/engines/accountingEngine.ts';
import type { BankTransaction } from '../domain/pos/types/domain.ts';
import { PBOS_FIRESTORE_COLLECTIONS as C, PbosPersistenceError, type PbosPersistenceAdapter } from './pbos-firestore-store.ts';
import type { PbosBillRecord } from './pbos-internal-workflows.ts';

/** Statements are imported explicitly; a statement balance is never invented from sales. */
export async function importBankStatement(adapter: PbosPersistenceAdapter, outletId: string, uid: string,
  rows: Array<Pick<BankTransaction, 'bankAccountId' | 'date' | 'utr' | 'description' | 'amountPaise' | 'direction'>>) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 100) throw new PbosPersistenceError('INVALID_STATEMENT', 'Import 1–100 statement rows.', 422);
  for (const row of rows) if (!row.utr || !row.bankAccountId || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) ||
    !Number.isSafeInteger(row.amountPaise) || row.amountPaise <= 0 || !['CREDIT','DEBIT'].includes(row.direction)) {
    throw new PbosPersistenceError('INVALID_STATEMENT', 'Statement requires account, date, UTR, direction and positive integer paise.', 422);
  }
  return adapter.runTransaction(async (tx) => {
    let inserted = 0;
    const pending: Array<{ id: string; row: typeof rows[number] }> = [];
    const seen = new Set<string>();
    for (const row of rows) {
      const id = crypto.createHash('sha256').update(JSON.stringify([outletId, row.bankAccountId, row.utr, row.direction])).digest('hex');
      if (seen.has(id)) throw new PbosPersistenceError('DUPLICATE_STATEMENT_ROW', 'Duplicate UTR in import.', 409);
      seen.add(id);
      const prior = await tx.get<BankTransaction & { outletId: string }>(C.bankTransactions, id);
      if (prior && (prior.amountPaise !== row.amountPaise || prior.date !== row.date)) throw new PbosPersistenceError('STATEMENT_CONFLICT', 'Previously imported UTR has different values.', 409);
      if (!prior) pending.push({ id, row });
    }
    for (const { id, row } of pending) { tx.create(C.bankTransactions, id, { ...row, id, outletId, status: 'UNMATCHED', importedByUid: uid }); inserted++; }
    return { inserted, duplicates: rows.length - inserted };
  });
}
export async function matchBankSettlement(adapter: PbosPersistenceAdapter, outletId: string, uid: string, statementId: string, billIds: string[]) {
  if (!Array.isArray(billIds) || !billIds.length || billIds.length > 100 || new Set(billIds).size !== billIds.length) throw new PbosPersistenceError('INVALID_SETTLEMENT', 'Choose distinct canonical bill IDs.', 422);
  return adapter.runTransaction(async (tx) => {
    const statement = await tx.get<BankTransaction & { outletId: string }>(C.bankTransactions, statementId);
    if (!statement || statement.outletId !== outletId) throw new PbosPersistenceError('STATEMENT_NOT_FOUND', 'Statement row not found.', 404);
    if (statement.direction !== 'CREDIT') throw new PbosPersistenceError('INVALID_SETTLEMENT', 'Only incoming UPI/card settlements may be matched here.', 422);
    if (statement.status === 'MATCHED') {
      if (statement.matchedLedgerRef !== [...billIds].sort().join(',')) throw new PbosPersistenceError('SETTLEMENT_CONFLICT', 'Statement already matched to other bills.', 409);
      return statement;
    }
    let clearingPaise = 0n;
    const resolvedIds: string[] = [];
    for (const reference of billIds) {
      let bill = await tx.get<PbosBillRecord>(C.bills, reference);
      if (!bill) {
        const matches = (await tx.list<PbosBillRecord>(C.bills, { field: 'billNumber', value: reference })).filter((row) => row.data.outletId === outletId);
        if (matches.length === 1) bill = matches[0].data;
      }
      const previous = bill ? await tx.get<any>(C.bankMatches, bill.billId) : null;
      if (!bill || bill.outletId !== outletId || bill.paymentStatus !== 'confirmed' || !bill.commercialSale) throw new PbosPersistenceError('INVALID_SETTLEMENT_BILL', 'Choose paid commercial bills from this outlet.', 409);
      if (previous) throw new PbosPersistenceError('SETTLEMENT_ALREADY_MATCHED', 'Bill clearing amount already settled.', 409);
      if (resolvedIds.includes(bill.billId)) throw new PbosPersistenceError('INVALID_SETTLEMENT', 'Same invoice selected twice.', 422);
      resolvedIds.push(bill.billId);
      for (const tender of bill.commercialSale.paymentSplits.filter((t) => ['UPI','CARD','ONLINE'].includes(t.method))) {
        if (!Number.isSafeInteger(tender.amountPaise) || tender.amountPaise <= 0) throw new PbosPersistenceError('INVALID_SETTLEMENT_TENDER', 'Invalid recorded tender paise.', 422);
        clearingPaise += BigInt(tender.amountPaise);
      }
    }
    if (!Number.isSafeInteger(statement.amountPaise) || statement.amountPaise <= 0 || clearingPaise !== BigInt(statement.amountPaise)) throw new PbosPersistenceError('SETTLEMENT_AMOUNT_MISMATCH', 'Statement amount must equal actual recorded electronic tenders. Review fees/partial settlements separately.', 422);
    const journal = createBalancedJournalEntry({ id: `settle_${statementId}`, branchId: outletId, referenceId: statement.utr,
      narration: 'Verified bank settlement', postedBy: uid, lines: [
        { accountCode: '1030', accountName: 'Business Bank Account', debitPaise: Number(clearingPaise), creditPaise: 0 },
        { accountCode: '1040', accountName: 'UPI & Card Clearing Receivable', debitPaise: 0, creditPaise: Number(clearingPaise) },
      ] });
    tx.create(C.journalEntries, journal.id, { ...journal, outletId });
    for (const billId of resolvedIds) tx.create(C.bankMatches, billId, { outletId, billId, statementId, matchedByUid: uid, createdAt: new Date().toISOString() });
    const matched = { ...statement, status: 'MATCHED' as const, matchedLedgerRef: [...billIds].sort().join(',') };
    tx.set(C.bankTransactions, statementId, matched); return matched;
  });
}
