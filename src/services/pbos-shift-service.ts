import crypto from 'node:crypto';
import {
  closeShiftBlind,
  sumDenominationsPaise,
  toCashierShiftView,
  type BlindShiftCloseResult,
} from '../domain/pos/engines/shiftEngine.ts';
import { createBalancedJournalEntry } from '../domain/pos/engines/accountingEngine.ts';
import type {
  DenominationCount,
  PettyCashExpense,
  Sale,
  Shift,
} from '../domain/pos/types/domain.ts';
import {
  PBOS_FIRESTORE_COLLECTIONS as C,
  PbosPersistenceError,
  type PbosPersistenceAdapter,
  resolvePbosPersistenceAdapter,
} from './pbos-firestore-store.ts';
import type { PbosBillRecord } from './pbos-internal-workflows.ts';
import { formatINR } from '../domain/pos/utils/formatters.ts';

export const DEFAULT_PETTY_CASH_FLOAT_PAISE = 200000; // ₹2,000 fixed imprest float
export const DEFAULT_OPENING_CASH_FLOAT_PAISE = 300000; // ₹3,000 sales drawer opening float

export interface OpenShiftParams {
  outletId: string;
  cashierUid: string;
  cashierName: string;
  deviceId?: string;
  openingCashPaise?: number;
  openingPettyCashPaise?: number;
}

export interface CloseShiftParams {
  shiftId: string;
  outletId: string;
  cashierUid: string;
  cashierName?: string;
  denominations: DenominationCount | Record<string, number>;
  countedPettyCashPaise: number;
  configuredPettyFloatPaise?: number;
  isOffline?: boolean;
}

export function normalizeDenominations(raw: any): DenominationCount {
  if (!raw || typeof raw !== 'object') {
    return { 500: 0, 200: 0, 100: 0, 50: 0, 20: 0, 10: 0, coinsPaise: 0 };
  }
  const c500 = Math.max(0, Math.round(Number(raw[500] ?? raw.c500 ?? 0) || 0));
  const c200 = Math.max(0, Math.round(Number(raw[200] ?? raw.c200 ?? 0) || 0));
  const c100 = Math.max(0, Math.round(Number(raw[100] ?? raw.c100 ?? 0) || 0));
  const c50 = Math.max(0, Math.round(Number(raw[50] ?? raw.c50 ?? 0) || 0));
  const c20 = Math.max(0, Math.round(Number(raw[20] ?? raw.c20 ?? 0) || 0));
  const c10 = Math.max(0, Math.round(Number(raw[10] ?? raw.c10 ?? 0) || 0));
  const extraCoinsPaise =
    Math.max(0, Math.round(Number(raw.c5 ?? raw[5] ?? 0) || 0)) * 500 +
    Math.max(0, Math.round(Number(raw.c2 ?? raw[2] ?? 0) || 0)) * 200 +
    Math.max(0, Math.round(Number(raw.c1 ?? raw[1] ?? 0) || 0)) * 100;
  const coinsPaise = Math.max(0, Math.round(Number(raw.coinsPaise ?? 0) || 0)) + extraCoinsPaise;
  return {
    500: c500,
    200: c200,
    100: c100,
    50: c50,
    20: c20,
    10: c10,
    coinsPaise,
  };
}

export interface ShiftClosingResponse {
  closedShift: Shift;
  cashierView: ReturnType<typeof toCashierShiftView>;
  managementReport: {
    shiftId: string;
    branchId: string;
    cashierName: string;
    openedAt: string;
    closedAt: string;
    openingCashPaise: number;
    cashSalesPaise: number;
    expectedSalesCashPaise: number;
    countedSalesCashPaise: number;
    cashVariancePaise: number;
    openingPettyCashPaise: number;
    approvedPettyExpensesPaise: number;
    expectedPettyCashPaise: number;
    countedPettyCashPaise: number;
    pettyCashVariancePaise: number;
    replenishmentPaise: number;
    pendingReplenishmentPaise: number;
    totalBillsCount: number;
    nonCashSalesPaise: {
      upiPaise: number;
      cardPaise: number;
    };
  };
  replenishmentJournalId?: string;
}

/**
 * Open a new shift for a cashier at an outlet.
 * If an active shift already exists for this cashier/outlet, returns the existing open shift.
 */
export async function openShift(
  adapter: PbosPersistenceAdapter,
  params: OpenShiftParams
): Promise<Shift> {
  const cleanOutlet = String(params.outletId || 'valayapatty-main').trim().toLowerCase();
  const cashierUid = String(params.cashierUid).trim();
  if (!cashierUid) {
    throw new PbosPersistenceError('INVALID_SHIFT', 'Cashier UID is required to open shift.', 422);
  }

  return adapter.runTransaction(async (tx) => {
    // Check for existing open shift for this outlet and cashier
    const existing = await tx.list<Shift>(C.shifts, { field: 'outletId', value: cleanOutlet });
    const active = existing.find(
      (d) => d.data.cashierUid === cashierUid && d.data.status === 'OPEN'
    );
    if (active) {
      return active.data;
    }

    const shiftId = `SHIFT-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const nowIso = new Date().toISOString();
    const newShift: Shift = {
      id: shiftId,
      branchId: cleanOutlet,
      cashierUid,
      cashierName: String(params.cashierName || 'Cashier').trim(),
      deviceId: String(params.deviceId || 'POS-TERMINAL-1').trim(),
      status: 'OPEN',
      openingCashPaise: Number.isSafeInteger(params.openingCashPaise) && (params.openingCashPaise ?? 0) >= 0
        ? params.openingCashPaise!
        : DEFAULT_OPENING_CASH_FLOAT_PAISE,
      openingPettyCashPaise: Number.isSafeInteger(params.openingPettyCashPaise) && (params.openingPettyCashPaise ?? 0) >= 0
        ? params.openingPettyCashPaise!
        : DEFAULT_PETTY_CASH_FLOAT_PAISE,
      openedAt: nowIso,
    };

    tx.create(C.shifts, shiftId, { ...newShift, outletId: cleanOutlet });
    return newShift;
  });
}

/**
 * Get active open shift for a cashier at an outlet.
 * If no open shift exists, auto-creates one with standard floats so transactions never have empty shiftId.
 */
export async function getOrCreateActiveShift(
  adapter: PbosPersistenceAdapter,
  outletId: string,
  cashierUid: string,
  cashierName = 'Cashier'
): Promise<Shift> {
  const cleanOutlet = String(outletId || 'valayapatty-main').trim().toLowerCase();
  const shifts = (await adapter.queryDocs<Shift>(C.shifts, { field: 'outletId', value: cleanOutlet })).map(
    (d) => d.data
  );
  const active = shifts.find(
    (s) => s.cashierUid === cashierUid && s.status === 'OPEN'
  );
  if (active) {
    return active;
  }
  return openShift(adapter, { outletId: cleanOutlet, cashierUid, cashierName });
}

/**
 * Blind Shift Closing — Cashier enters physical denomination counts and counted petty cash.
 * Expected balances and sales totals are computed server-side and withheld from cashier view.
 */
export async function closeShift(
  adapter: PbosPersistenceAdapter,
  params: CloseShiftParams
): Promise<ShiftClosingResponse> {
  const cleanOutlet = String(params.outletId || 'valayapatty-main').trim().toLowerCase();
  const shiftId = String(params.shiftId).trim();
  if (!shiftId) {
    throw new PbosPersistenceError('INVALID_SHIFT_ID', 'Shift ID is required.', 422);
  }

  return adapter.runTransaction(async (tx) => {
    const shiftDoc = await tx.get<Shift & { outletId: string }>(C.shifts, shiftId);
    if (!shiftDoc || shiftDoc.branchId !== cleanOutlet) {
      throw new PbosPersistenceError('SHIFT_NOT_FOUND', `Shift ${shiftId} not found in outlet ${cleanOutlet}.`, 404);
    }
    if (shiftDoc.status !== 'OPEN') {
      throw new PbosPersistenceError('SHIFT_ALREADY_CLOSED', `Shift ${shiftId} is already closed.`, 409);
    }

    // 1. Fetch bills assigned to this specific shift
    const allBills = (await tx.list<PbosBillRecord>(C.bills, { field: 'outletId', value: cleanOutlet })).map(
      (d) => d.data
    );
    const billsInShift = allBills.filter(
      (b) => b.commercialSale?.shiftId === shiftId || (!b.commercialSale?.shiftId && b.createdAt >= shiftDoc.openedAt)
    );
    const salesInShift: Sale[] = billsInShift
      .filter((b): b is PbosBillRecord & { commercialSale: Sale } => Boolean(b.commercialSale))
      .map((b) => ({ ...b.commercialSale, shiftId }));

    // 2. Fetch approved petty cash expenses for this shift
    const allPetty = (await tx.list<PettyCashExpense>(C.pettyCashExpenses, { field: 'outletId', value: cleanOutlet })).map(
      (d) => d.data
    );
    const pettyExpensesInShift = allPetty.filter((p) => p.shiftId === shiftId);

    const configuredPettyFloatPaise =
      params.configuredPettyFloatPaise ?? shiftDoc.openingPettyCashPaise ?? DEFAULT_PETTY_CASH_FLOAT_PAISE;

    const normalizedDenominations = normalizeDenominations(params.denominations);

    // 3. Compute blind close math using canonical shiftEngine
    const blindResult: BlindShiftCloseResult = closeShiftBlind({
      shift: shiftDoc,
      salesInShift,
      pettyExpensesInShift,
      configuredPettyFloatPaise,
      denominations: normalizedDenominations,
      countedPettyCashPaise: params.countedPettyCashPaise,
      isOffline: params.isOffline,
    });

    const { closedShift, replenishmentPaise, eligiblePettyExpenses } = blindResult;

    // 4. If petty cash replenishment occurred from sales cash, post balanced internal transfer journal
    let replenishmentJournalId: string | undefined;
    if (replenishmentPaise > 0) {
      replenishmentJournalId = `je_repl_${shiftId}_${Date.now()}`;
      const replJournal = createBalancedJournalEntry({
        id: replenishmentJournalId,
        branchId: cleanOutlet,
        referenceId: shiftId,
        narration: `Petty cash float replenishment from daily sales cash for shift ${shiftId}`,
        postedBy: shiftDoc.cashierName,
        lines: [
          {
            accountCode: '1020',
            accountName: 'Petty Cash Imprest Float',
            debitPaise: replenishmentPaise,
            creditPaise: 0,
          },
          {
            accountCode: '1010',
            accountName: 'Cash in Hand (Sales Drawer)',
            debitPaise: 0,
            creditPaise: replenishmentPaise,
          },
        ],
      });
      tx.create(C.journalEntries, replJournal.id, { ...replJournal, outletId: cleanOutlet });

      // Mark petty expenses as consolidated into daily expense
      for (const expense of eligiblePettyExpenses) {
        tx.set(C.pettyCashExpenses, expense.id, {
          ...expense,
          postedToDailyExpense: true,
          outletId: cleanOutlet,
        });
      }
    }

    // 5. Update shift record to CLOSED
    tx.set(C.shifts, shiftId, { ...closedShift, outletId: cleanOutlet });

    // Also mirror into legacy shiftClosings collection for backward compatibility
    const closingRecord = {
      shiftId: closedShift.id,
      outletId: cleanOutlet,
      closedByRole: 'cashier',
      closedByName: closedShift.cashierName,
      shiftDate: (closedShift.closedAt || new Date().toISOString()).slice(0, 10),
      declaredCashInr: Math.round((closedShift.countedSalesCashPaise || 0) / 100),
      expectedCashInr: Math.round((closedShift.expectedSalesCashPaise || 0) / 100),
      varianceInr: Math.round((closedShift.cashVariancePaise || 0) / 100),
      billsCount: billsInShift.length,
      closedAt: closedShift.closedAt || new Date().toISOString(),
    };
    tx.create(C.shiftClosings, shiftId, closingRecord);

    // 6. Non-cash sales breakdown for management report
    let upiPaise = 0;
    let cardPaise = 0;
    for (const sale of salesInShift) {
      if (sale.paymentStatus === 'REFUNDED') continue;
      for (const split of sale.paymentSplits) {
        if (split.method === 'UPI') upiPaise += split.amountPaise;
        if (split.method === 'CARD') cardPaise += split.amountPaise;
      }
    }

    const managementReport = {
      shiftId: closedShift.id,
      branchId: cleanOutlet,
      cashierName: closedShift.cashierName,
      openedAt: closedShift.openedAt,
      closedAt: closedShift.closedAt!,
      openingCashPaise: closedShift.openingCashPaise,
      cashSalesPaise: (closedShift.expectedSalesCashPaise || 0) - closedShift.openingCashPaise,
      expectedSalesCashPaise: closedShift.expectedSalesCashPaise || 0,
      countedSalesCashPaise: closedShift.countedSalesCashPaise || 0,
      cashVariancePaise: closedShift.cashVariancePaise || 0,
      openingPettyCashPaise: closedShift.openingPettyCashPaise,
      approvedPettyExpensesPaise: (closedShift.openingPettyCashPaise - (closedShift.expectedPettyCashPaise || 0)),
      expectedPettyCashPaise: closedShift.expectedPettyCashPaise || 0,
      countedPettyCashPaise: closedShift.countedPettyCashPaise || 0,
      pettyCashVariancePaise: closedShift.pettyCashVariancePaise || 0,
      replenishmentPaise: closedShift.replenishmentPaise || 0,
      pendingReplenishmentPaise: closedShift.pendingReplenishmentPaise || 0,
      totalBillsCount: billsInShift.length,
      nonCashSalesPaise: { upiPaise, cardPaise },
    };

    return {
      closedShift,
      cashierView: toCashierShiftView(closedShift),
      managementReport,
      replenishmentJournalId,
    };
  });
}

/**
 * Format a WhatsApp shift-closing report message for administrator notifications.
 */
export function formatWhatsAppShiftClosingReport(report: ShiftClosingResponse['managementReport']): string {
  const varianceSign = report.cashVariancePaise >= 0 ? '+' : '';
  const pettyVarianceSign = report.pettyCashVariancePaise >= 0 ? '+' : '';
  return [
    `*PAANAGAM SHIFT CLOSING REPORT*`,
    `--------------------------------`,
    `Outlet: ${report.branchId}`,
    `Shift ID: ${report.shiftId}`,
    `Cashier: ${report.cashierName}`,
    `Closed At: ${report.closedAt}`,
    `Total Bills: ${report.totalBillsCount}`,
    ``,
    `*Cash Drawer Reconciliation:*`,
    `- Opening Float: ${formatINR(report.openingCashPaise)}`,
    `- Cash Sales: ${formatINR(report.cashSalesPaise)}`,
    `- Expected Cash: ${formatINR(report.expectedSalesCashPaise)}`,
    `- Counted Cash: ${formatINR(report.countedSalesCashPaise)}`,
    `- Cash Variance: ${varianceSign}${formatINR(report.cashVariancePaise)}`,
    ``,
    `*Petty Cash Imprest:*`,
    `- Opening Float: ${formatINR(report.openingPettyCashPaise)}`,
    `- Approved Expenses: ${formatINR(report.approvedPettyExpensesPaise)}`,
    `- Expected Petty: ${formatINR(report.expectedPettyCashPaise)}`,
    `- Counted Petty: ${formatINR(report.countedPettyCashPaise)}`,
    `- Petty Variance: ${pettyVarianceSign}${formatINR(report.pettyCashVariancePaise)}`,
    `- Replenishment: ${formatINR(report.replenishmentPaise)}`,
    ``,
    `*Digital Settlements:*`,
    `- UPI Total: ${formatINR(report.nonCashSalesPaise.upiPaise)}`,
    `- Card Total: ${formatINR(report.nonCashSalesPaise.cardPaise)}`,
    `--------------------------------`,
    `Status: VERIFIED AUDITED SHIFT`,
  ].join('\n');
}
