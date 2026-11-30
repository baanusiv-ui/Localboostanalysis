import crypto from 'node:crypto';
import { createBalancedJournalEntry } from '../domain/pos/engines/accountingEngine.ts';
import type { BankTransaction } from '../domain/pos/types/domain.ts';
import {
  PBOS_FIRESTORE_COLLECTIONS as C,
  PbosPersistenceError,
  type PbosPersistenceAdapter,
} from './pbos-firestore-store.ts';
import type { PbosBillRecord } from './pbos-internal-workflows.ts';

export interface BankAccountRecord {
  id: string;
  outletId: string;
  accountNumber: string;
  bankName: string;
  ifscCode: string;
  branchName: string;
  accountType: 'CURRENT' | 'SAVINGS' | 'ESCROW';
  active: boolean;
  createdByUid: string;
  createdAt: string;
}

/** Statements are imported explicitly; a statement balance is never invented from sales. */
export async function importBankStatement(
  adapter: PbosPersistenceAdapter,
  outletId: string,
  uid: string,
  rows: Array<
    Pick<
      BankTransaction,
      'bankAccountId' | 'date' | 'utr' | 'description' | 'amountPaise' | 'direction'
    >
  >
) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 100) {
    throw new PbosPersistenceError('INVALID_STATEMENT', 'Import 1–100 statement rows.', 422);
  }
  for (const row of rows) {
    if (
      !row.utr ||
      !row.bankAccountId ||
      !/^\d{4}-\d{2}-\d{2}$/.test(row.date) ||
      !Number.isSafeInteger(row.amountPaise) ||
      row.amountPaise <= 0 ||
      !['CREDIT', 'DEBIT'].includes(row.direction)
    ) {
      throw new PbosPersistenceError(
        'INVALID_STATEMENT',
        'Statement requires account, date, UTR, direction and positive integer paise.',
        422
      );
    }
  }

  return adapter.runTransaction(async (tx) => {
    let inserted = 0;
    const pending: Array<{ id: string; row: (typeof rows)[number] }> = [];
    const seen = new Set<string>();

    for (const row of rows) {
      const id = crypto
        .createHash('sha256')
        .update(JSON.stringify([outletId, row.bankAccountId, row.utr, row.direction]))
        .digest('hex');
      if (seen.has(id)) {
        throw new PbosPersistenceError('DUPLICATE_STATEMENT_ROW', 'Duplicate UTR in import.', 409);
      }
      seen.add(id);
      const prior = await tx.get<BankTransaction & { outletId: string }>(C.bankTransactions, id);
      if (prior && (prior.amountPaise !== row.amountPaise || prior.date !== row.date)) {
        throw new PbosPersistenceError(
          'STATEMENT_CONFLICT',
          'Previously imported UTR has different values.',
          409
        );
      }
      if (!prior) pending.push({ id, row });
    }

    for (const { id, row } of pending) {
      tx.create(C.bankTransactions, id, {
        ...row,
        id,
        outletId,
        status: 'UNMATCHED',
        importedByUid: uid,
      });
      inserted++;
    }
    return { inserted, duplicates: rows.length - inserted };
  });
}

/**
 * Parse CSV Bank Statement lines into validated statement rows.
 */
export function parseBankStatementCsv(
  csvText: string,
  bankAccountId: string
): Array<Pick<BankTransaction, 'bankAccountId' | 'date' | 'utr' | 'description' | 'amountPaise' | 'direction'>> {
  const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];

  const headers = lines[0].toLowerCase().split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
  const dateIdx = headers.findIndex((h) => h.includes('date'));
  const utrIdx = headers.findIndex((h) => h.includes('utr') || h.includes('ref') || h.includes('tx'));
  const descIdx = headers.findIndex((h) => h.includes('desc') || h.includes('particular'));
  const amountIdx = headers.findIndex((h) => h.includes('amount') || h.includes('credit') || h.includes('debit'));
  const directionIdx = headers.findIndex((h) => h.includes('type') || h.includes('direction') || h.includes('cr/dr'));

  const parsedRows: Array<Pick<BankTransaction, 'bankAccountId' | 'date' | 'utr' | 'description' | 'amountPaise' | 'direction'>> = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    if (cols.length < 3) continue;

    const rawDate = dateIdx >= 0 ? cols[dateIdx] : cols[0];
    const rawUtr = utrIdx >= 0 ? cols[utrIdx] : cols[1];
    const rawDesc = descIdx >= 0 ? cols[descIdx] : cols[2] || 'Bank transaction';
    const rawAmount = amountIdx >= 0 ? cols[amountIdx] : cols[3];
    const rawDirection = directionIdx >= 0 ? cols[directionIdx] : 'CREDIT';

    // Normalize date to YYYY-MM-DD
    let normalizedDate = rawDate;
    if (/^\d{2}[-/]\d{2}[-/]\d{4}$/.test(rawDate)) {
      const [d, m, y] = rawDate.split(/[-/]/);
      normalizedDate = `${y}-${m}-${d}`;
    }

    const numAmount = Math.abs(parseFloat(rawAmount.replace(/[^0-9.-]/g, '')) || 0);
    const amountPaise = Math.round(numAmount * 100);
    const direction = rawDirection.toUpperCase().includes('DR') || rawDirection.toUpperCase().includes('DEBIT') ? 'DEBIT' : 'CREDIT';

    if (amountPaise > 0 && rawUtr) {
      parsedRows.push({
        bankAccountId,
        date: /^\d{4}-\d{2}-\d{2}$/.test(normalizedDate) ? normalizedDate : new Date().toISOString().slice(0, 10),
        utr: rawUtr,
        description: rawDesc,
        amountPaise,
        direction,
      });
    }
  }

  return parsedRows;
}

/**
 * Match a Bank Transaction against one or more commercial bills.
 * Supports:
 * - Exact matching.
 * - Payment Gateway / Bank charges fee deduction: statement.amount + fee = clearing.
 * - Reversible matching.
 */
export async function matchBankSettlement(
  adapter: PbosPersistenceAdapter,
  outletId: string,
  uid: string,
  statementId: string,
  billIds: string[],
  options?: { feePaise?: number }
) {
  if (!Array.isArray(billIds) || !billIds.length || billIds.length > 100 || new Set(billIds).size !== billIds.length) {
    throw new PbosPersistenceError('INVALID_SETTLEMENT', 'Choose distinct canonical bill IDs.', 422);
  }

  const feePaise = Math.max(0, Math.round(Number(options?.feePaise || 0)));

  return adapter.runTransaction(async (tx) => {
    const statement = await tx.get<BankTransaction & { outletId: string; feePaise?: number }>(
      C.bankTransactions,
      statementId
    );
    if (!statement || statement.outletId !== outletId) {
      throw new PbosPersistenceError('STATEMENT_NOT_FOUND', 'Statement row not found.', 404);
    }
    if (statement.direction !== 'CREDIT') {
      throw new PbosPersistenceError(
        'INVALID_SETTLEMENT',
        'Only incoming settlements (CREDIT) may be matched to sales clearing receivable.',
        422
      );
    }
    if (statement.status === 'MATCHED') {
      if (statement.matchedLedgerRef !== [...billIds].sort().join(',')) {
        throw new PbosPersistenceError(
          'SETTLEMENT_CONFLICT',
          'Statement already matched to other bills.',
          409
        );
      }
      return statement;
    }

    let clearingPaise = 0;
    const resolvedIds: string[] = [];

    for (const reference of billIds) {
      let bill = await tx.get<PbosBillRecord>(C.bills, reference);
      if (!bill) {
        const matches = (
          await tx.list<PbosBillRecord>(C.bills, { field: 'billNumber', value: reference })
        ).filter((row) => row.data.outletId === outletId);
        if (matches.length === 1) bill = matches[0].data;
      }
      const previous = bill ? await tx.get<any>(C.bankMatches, bill.billId) : null;
      if (
        !bill ||
        bill.outletId !== outletId ||
        bill.paymentStatus !== 'confirmed' ||
        !bill.commercialSale
      ) {
        throw new PbosPersistenceError(
          'INVALID_SETTLEMENT_BILL',
          'Choose paid commercial bills from this outlet.',
          409
        );
      }
      if (previous && previous.status !== 'REVERSED') {
        throw new PbosPersistenceError(
          'SETTLEMENT_ALREADY_MATCHED',
          `Bill ${bill.billNumber || bill.billId} clearing amount is already settled.`,
          409
        );
      }
      if (resolvedIds.includes(bill.billId)) {
        throw new PbosPersistenceError('INVALID_SETTLEMENT', 'Same invoice selected twice.', 422);
      }
      resolvedIds.push(bill.billId);
      clearingPaise += bill.commercialSale.paymentSplits
        .filter((t) => ['UPI', 'CARD', 'ONLINE'].includes(t.method))
        .reduce((sum, t) => sum + t.amountPaise, 0);
    }

    const netDepositPaise = statement.amountPaise;
    const expectedClearingWithFees = netDepositPaise + feePaise;

    if (clearingPaise !== expectedClearingWithFees) {
      throw new PbosPersistenceError(
        'SETTLEMENT_AMOUNT_MISMATCH',
        `Settlement amount mismatch: Statement received ${netDepositPaise} paise + fee ${feePaise} paise (= ${expectedClearingWithFees}) does not match bill clearing total of ${clearingPaise} paise.`,
        422
      );
    }

    // Build balanced double-entry settlement journal
    const lines = [
      {
        accountCode: '1030',
        accountName: 'HDFC Business Bank Account',
        debitPaise: netDepositPaise,
        creditPaise: 0,
      },
    ];

    if (feePaise > 0) {
      lines.push({
        accountCode: '6500', // Marketing & Gateway Commissions / Bank Charges
        accountName: 'Marketing & Delivery Commissions',
        debitPaise: feePaise,
        creditPaise: 0,
      });
    }

    lines.push({
      accountCode: '1040',
      accountName: 'UPI & Card Clearing Receivable',
      debitPaise: 0,
      creditPaise: clearingPaise,
    });

    const journal = createBalancedJournalEntry({
      id: `settle_${statementId}`,
      branchId: outletId,
      referenceId: statement.utr,
      narration: `Verified bank settlement (UTR: ${statement.utr}${feePaise > 0 ? `, fee: ₹${feePaise / 100}` : ''})`,
      postedBy: uid,
      lines,
    });

    tx.create(C.journalEntries, journal.id, { ...journal, outletId });

    for (const billId of resolvedIds) {
      tx.create(C.bankMatches, billId, {
        outletId,
        billId,
        statementId,
        feePaise,
        status: 'ACTIVE',
        matchedByUid: uid,
        createdAt: new Date().toISOString(),
      });
    }

    const matched = {
      ...statement,
      status: 'MATCHED' as const,
      feePaise,
      matchedLedgerRef: [...billIds].sort().join(','),
      matchedAt: new Date().toISOString(),
      matchedByUid: uid,
    };
    tx.set(C.bankTransactions, statementId, matched);
    return matched;
  });
}

/**
 * Revert an incorrect bank match without deleting historical records.
 * Posts an authorized reversal journal entry and restores transaction status to UNMATCHED.
 */
export async function revertBankMatch(
  adapter: PbosPersistenceAdapter,
  outletId: string,
  uid: string,
  statementId: string,
  reversalReason: string
) {
  if (!String(reversalReason || '').trim()) {
    throw new PbosPersistenceError('REVERSAL_REASON_REQUIRED', 'Reversal reason is required.', 422);
  }

  return adapter.runTransaction(async (tx) => {
    const statement = await tx.get<BankTransaction & { outletId: string; feePaise?: number }>(
      C.bankTransactions,
      statementId
    );
    if (!statement || statement.outletId !== outletId) {
      throw new PbosPersistenceError('STATEMENT_NOT_FOUND', 'Statement row not found.', 404);
    }
    if (statement.status !== 'MATCHED') {
      throw new PbosPersistenceError('NOT_MATCHED', 'Statement is not currently matched.', 409);
    }

    if ((statement as any).settlementKind === 'CANONICAL_BATCH') {
      throw new PbosPersistenceError('CANONICAL_REVERSAL_REQUIRED', 'Canonical batch settlements require a dedicated reviewed reversal.', 409);
    }

    const feePaise = statement.feePaise || 0;
    const netDepositPaise = statement.amountPaise;
    const clearingPaise = netDepositPaise + feePaise;

    // Authorized reversal journal entry: Reverses debits and credits
    const reversalLines = [
      {
        accountCode: '1040',
        accountName: 'UPI & Card Clearing Receivable',
        debitPaise: clearingPaise,
        creditPaise: 0,
      },
      {
        accountCode: '1030',
        accountName: 'HDFC Business Bank Account',
        debitPaise: 0,
        creditPaise: netDepositPaise,
      },
    ];

    if (feePaise > 0) {
      reversalLines.push({
        accountCode: '6500',
        accountName: 'Marketing & Delivery Commissions',
        debitPaise: 0,
        creditPaise: feePaise,
      });
    }

    const reversalJournal = createBalancedJournalEntry({
      id: `revert_settle_${statementId}_${Date.now()}`,
      branchId: outletId,
      referenceId: statement.utr,
      narration: `Reversal of bank settlement ${statement.utr}: ${reversalReason}`,
      postedBy: uid,
      lines: reversalLines,
    });

    tx.create(C.journalEntries, reversalJournal.id, { ...reversalJournal, outletId });

    // Mark previous matches as reversed
    const matchedBillIds = (statement.matchedLedgerRef || '').split(',').filter(Boolean);
    for (const billId of matchedBillIds) {
      const matchDoc = await tx.get<any>(C.bankMatches, billId);
      if (matchDoc) {
        tx.set(C.bankMatches, billId, {
          ...matchDoc,
          status: 'REVERSED',
          reversalReason,
          reversedByUid: uid,
          reversedAt: new Date().toISOString(),
        });
      }
    }

    const reverted = {
      ...statement,
      status: 'UNMATCHED' as const,
      matchedLedgerRef: null,
      lastReversal: {
        reason: reversalReason,
        reversedByUid: uid,
        reversedAt: new Date().toISOString(),
      },
    };
    tx.set(C.bankTransactions, statementId, reverted);
    return reverted;
  });
}

/**
 * Add or update bank account record.
 */
export async function saveBankAccount(
  adapter: PbosPersistenceAdapter,
  outletIdOrData:
    | string
    | (Partial<BankAccountRecord> & { accountNumber: string; bankName: string; outletId?: string; createdByUid?: string }),
  uid?: string,
  maybeData?: Partial<BankAccountRecord> & { accountNumber: string; bankName: string }
): Promise<BankAccountRecord> {
  const data = typeof outletIdOrData === 'string' ? maybeData! : outletIdOrData;
  const outletId = typeof outletIdOrData === 'string' ? outletIdOrData : (data.outletId || 'valayapatty-main');
  const actorUid = uid || data.createdByUid || 'system';
  const id = data.id || `BA-${data.accountNumber.slice(-4)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const record: BankAccountRecord = {
    id,
    outletId,
    accountNumber: String(data.accountNumber).trim(),
    bankName: String(data.bankName).trim(),
    ifscCode: String(data.ifscCode || 'HDFC0001234').trim().toUpperCase(),
    branchName: String(data.branchName || 'Namakkal Main').trim(),
    accountType: data.accountType || 'CURRENT',
    active: data.active !== false,
    createdByUid: actorUid,
    createdAt: data.createdAt || new Date().toISOString(),
  };

  await adapter.runTransaction(async (tx) => {
    tx.set(C.bankAccounts, id, record);
  });
  return record;
}
