import { cashierShiftKey, normalizeCanonicalShift } from './pbos-shift-accounting.ts';
import { readShiftDrawerCash } from './pbos-shift-drawer.ts';
import { calculateBatchCostPaise, sumPaise, quantityToScaled, scaledToQuantity } from './pbos-exact-money.ts';
import { splitGstPaise } from './pbos-exact-money.ts';
import crypto from 'node:crypto';
import { PbosPosRepository } from './pbos-pos-repository.ts';
import type { HeldBill, ReceiptPrinterConfig, ReturnRefundRecord, Sale, Recipe } from '../domain/pos/types/domain.ts';
import { buildJournalEntriesForSaleCancellation } from '../domain/pos/engines/accountingEngine.ts';
import { PBOS_FIRESTORE_COLLECTIONS as C, PbosPersistenceError, type PbosPersistenceAdapter } from './pbos-firestore-store.ts';
import { catalogProduct, scopedCatalog, type CommercialCheckout } from './pbos-commercial-pricing.ts';
import { getPbosOperationalState, computeAnalyticsSnapshot, type PbosOrderRecord, type PbosBillRecord, type PbosInventoryBatch } from './pbos-internal-workflows.ts';

export const DEFAULT_PRINTER: ReceiptPrinterConfig = {
  printerName: 'Browser receipt printer',
  paperWidthMm: 80,
  connectionType: 'BROWSER_PRINT',
  networkIp: '',
  headerEnglish: 'Paanagam Café',
  headerTamil: 'பானகம் கஃபே',
  gstin: '',
  footerNote: 'Thank you · நன்றி',
  autoPrintOnSale: false,
  kickCashDrawer: false,
  gatewayConnected: false,
  printDensity: 4,
  autoCut: true,
  autoCutMode: 'PARTIAL',
  feedLinesBeforeCut: 3,
  bluetoothDeviceAddress: '',
  bluetoothDeviceName: '',
  usbVendorId: null,
  usbProductId: null,
  usbBaudRate: 9600,
  copies: 1,
};

export function normalizePrinterConfig(raw?: Partial<ReceiptPrinterConfig> | null): ReceiptPrinterConfig {
  const merged = { ...DEFAULT_PRINTER, ...(raw || {}) };
  const validConn = ['BLUETOOTH_CLASSIC', 'USB_SERIAL', 'BROWSER_PRINT', 'USB_ESC_POS', 'NETWORK_IP'];
  const connectionType = validConn.includes(String(merged.connectionType))
    ? (merged.connectionType === 'USB_ESC_POS' ? 'USB_SERIAL' : merged.connectionType)
    : DEFAULT_PRINTER.connectionType;
  const densityNum = Number(merged.printDensity);
  const printDensity = Number.isFinite(densityNum) ? Math.min(8, Math.max(1, Math.round(densityNum))) : 4;
  const feedNum = Number(merged.feedLinesBeforeCut);
  const feedLinesBeforeCut = Number.isFinite(feedNum) ? Math.min(8, Math.max(0, Math.round(feedNum))) : 3;
  const baudCandidates = [9600, 19200, 38400, 57600, 115200] as const;
  const usbBaudRate = baudCandidates.includes(Number(merged.usbBaudRate) as any)
    ? (Number(merged.usbBaudRate) as ReceiptPrinterConfig['usbBaudRate'])
    : 9600;
  return {
    ...merged,
    paperWidthMm: merged.paperWidthMm === 58 ? 58 : 80,
    connectionType,
    printDensity,
    autoCut: merged.autoCut !== false,
    autoCutMode: merged.autoCutMode === 'FULL' ? 'FULL' : 'PARTIAL',
    feedLinesBeforeCut,
    bluetoothDeviceAddress: String(merged.bluetoothDeviceAddress || '').trim().toUpperCase().slice(0, 32),
    bluetoothDeviceName: String(merged.bluetoothDeviceName || '').trim().slice(0, 120),
    usbVendorId: merged.usbVendorId != null && Number.isInteger(Number(merged.usbVendorId)) ? Number(merged.usbVendorId) : null,
    usbProductId: merged.usbProductId != null && Number.isInteger(Number(merged.usbProductId)) ? Number(merged.usbProductId) : null,
    usbBaudRate,
    copies: merged.copies === 2 ? 2 : 1,
    autoPrintOnSale: Boolean(merged.autoPrintOnSale),
    kickCashDrawer: connectionType !== 'BROWSER_PRINT' && Boolean(merged.kickCashDrawer),
    gatewayConnected: false,
  };
}

export async function getPrinterConfig(adapter: PbosPersistenceAdapter, outletId: string): Promise<ReceiptPrinterConfig> {
  const repository = new PbosPosRepository(adapter, outletId);
  const stored = await repository.printer();
  return normalizePrinterConfig(stored);
}

export function redactBillCosts(bill: PbosBillRecord): PbosBillRecord {
  if (!bill.commercialSale) { const { inventoryAllocations, ...safe } = bill; return safe; }
  const { cogsPaise, historicalProfitSnapshot, ...sale } = bill.commercialSale;
  const items = sale.items.map(({ fifoCostPaise, historicalIngredientCostPaise, historicalPackagingCostPaise,
    historicalOverheadPaise, historicalGrossProfitPaise, ...item }) => item);
  const { inventoryAllocations, ...safe } = bill;
  return { ...safe, commercialSale: { ...sale, items } as Sale };
}
export async function posWorkspace(adapter: PbosPersistenceAdapter, outletId: string, orgId?:number) {
  const state = await getPbosOperationalState(outletId, { adapter });
  const repository = new PbosPosRepository(adapter, outletId, orgId);
  const [held, credits, settings] = await Promise.all([
    repository.heldBills(), repository.creditNotes(), repository.printer(),
  ]);
  return { products: scopedCatalog(state.catalog, outletId).map(catalogProduct),
    receiptConfigured: Boolean(process.env.WHATSAPP_ACCESS_TOKEN || process.env.META_WHATSAPP_ACCESS_TOKEN),
    pendingCounterBills: state.bills.filter(b=>orgId!==undefined&&b.orgId===orgId&&b.sourceChannel==='pos_counter'&&b.paymentStatus==='pending'&&!b.creditAuthorization&&!b.paymentReference&&b.commercialSale?.kdsStatus==='NEW'&&b.commercialSale.paymentSplits.length===0).map(b=>({billId:b.billId,billNumber:b.billNumber,totalInr:b.grandTotalInr})),
    sales: state.bills.filter((b) => b.commercialSale && (orgId === undefined ? adapter.driverName === 'test_in_memory' : b.orgId === orgId)).map((b) => redactBillCosts(b).commercialSale!),
    heldBills: held, returnRefunds: credits, receiptPrinterConfig: normalizePrinterConfig(settings),
    // Only operational quantity/recipe projections; no cost snapshots are exposed here.
    recipes: state.recipes.filter((r) => r.status === 'published').map((r) => ({ id: r.recipeId, productId: r.sku,
      version: r.version, approved: true, yieldPortions: r.yieldServings, packagingCostPaise: 0, energyAllocationPaise: 0,
      ingredients: r.bomIngredients.map((i) => ({ ingredientId: i.ingredientCode, qty: i.qtyPerUnit, qtyPerBatch: i.qtyPerUnit,
        prepLossPercent: 0, cookLossPercent: 0, unit: i.unit === 'ltr' ? 'l' : i.unit })) as Recipe['ingredients'] })),
    ingredients: state.inventory.map((i) => ({ id: i.ingredientCode, name: i.ingredientName, unit: i.unit })),
    batches: state.inventory.map((i) => ({ id: i.ingredientCode, ingredientId: i.ingredientCode, branchId: outletId,
      remainingQty: i.lots.filter((lot) => !lot.expiryDate || lot.expiryDate.slice(0,10) >= new Date().toISOString().slice(0,10)).reduce((sum,lot) => sum + lot.quantity, 0) })),
  };
}
export async function holdCart(adapter: PbosPersistenceAdapter, outletId: string, uid: string, input: {
  id: string; label: string; orderType: HeldBill['orderType']; tableNumber?: string; discountPercent: number; lines: HeldBill['lines'];
}, orgId?: number) {
  if (orgId === undefined && adapter.driverName !== 'test_in_memory') throw new PbosPersistenceError('ORGANISATION_SCOPE_DENIED','Verified organisation required.',403);
  if (!/^[\w-]{1,100}$/.test(input.id) || !Array.isArray(input.lines) || !input.lines.length || input.lines.length > 100 ||
    !Number.isFinite(input.discountPercent) || input.discountPercent < 0 || input.discountPercent > 100 ||
    !['DINE_IN','TAKEAWAY','DELIVERY','QR_TABLE','ONLINE'].includes(input.orderType)) throw new PbosPersistenceError('INVALID_HELD_CART', 'Invalid held cart.', 422);
  if (input.lines.some((l) => !l.productId || !Number.isInteger(l.qty) || l.qty < 1 || l.qty > 500 || !Array.isArray(l.modifierIds))) throw new PbosPersistenceError('INVALID_HELD_CART', 'Invalid held cart line.', 422);
  const id = orgId === undefined ? `${outletId}__${input.id}` : `${orgId}__${outletId}__${input.id}`;
  return adapter.runTransaction(async (tx) => {
    const existing = await tx.get<any>(C.heldBills, id);
    if (existing) {
      if (existing.orgId !== orgId || existing.outletId !== outletId || existing.createdByUid !== uid || existing.status !== 'held') throw new PbosPersistenceError('HELD_BILL_CONFLICT', 'Held bill key already used.', 409);
      return existing;
    }
    const held = { ...input, id, tableNumber: input.tableNumber || '', outletId, ...(orgId !== undefined ? {orgId} : {}), createdByUid: uid,
      createdAt: new Date().toISOString(), status: 'held' };
    tx.create(C.heldBills, id, held); return held;
  });
}
export async function cancelHeldCart(adapter: PbosPersistenceAdapter, outletId: string, id: string, uid: string, orgId?: number) {
  if (orgId === undefined && adapter.driverName !== 'test_in_memory') throw new PbosPersistenceError('ORGANISATION_SCOPE_DENIED','Verified organisation required.',403);
  return adapter.runTransaction(async (tx) => {
    const held = await tx.get<any>(C.heldBills, id);
    if (!held || held.outletId !== outletId || held.orgId !== orgId) throw new PbosPersistenceError('HELD_BILL_NOT_FOUND', 'Held bill not found.', 404);
    if (held.status !== 'held') throw new PbosPersistenceError('HELD_BILL_CONFLICT', 'Held bill already checked out.', 409);
    tx.set(C.heldBills, id, { ...held, status: 'cancelled', cancelledByUid: uid, updatedAt: new Date().toISOString() });
  });
}
export async function refundCommercialBill(adapter: PbosPersistenceAdapter, outletId: string, uid: string, input: {
  billId: string; reason: string; refundMethod: ReturnRefundRecord['refundMethod'];
}, orgId?: number) {
  if (!input.reason?.trim() || !['CASH','UPI','CARD','ONLINE'].includes(input.refundMethod)) throw new PbosPersistenceError('INVALID_REFUND', 'Provide refund method and reason.', 422);
  return adapter.runTransaction(async (tx) => {
    const bill = await tx.get<PbosBillRecord>(C.bills, input.billId);
    if (!bill || bill.outletId !== outletId) throw new PbosPersistenceError('BILL_NOT_FOUND', 'Bill not found.', 404);
    if (orgId !== undefined && bill.orgId !== orgId) throw new PbosPersistenceError('ORGANISATION_SCOPE_DENIED', 'Bill does not belong to the verified organisation.', 403);
    const prior = await tx.get<ReturnRefundRecord>(C.creditNotes, bill.billId);
    if (prior) return prior;
    const sale = bill.commercialSale;
    if (!sale || bill.paymentStatus !== 'confirmed') throw new PbosPersistenceError('REFUND_STATE_CONFLICT', 'Only a paid canonical commercial bill can be refunded.', 409);
    const shift = sale.shiftId ? await tx.get<any>(C.shifts, sale.shiftId) : null;
    if (shift && (shift.outletId !== outletId || (bill.orgId !== undefined && shift.orgId !== bill.orgId))) throw new PbosPersistenceError('REFUND_SHIFT_SCOPE_CONFLICT', 'Sale shift requires reconciliation.', 409);
    // A refund debits the actual open sales drawer, never a closed historical count.
    const cashShiftId = input.refundMethod === 'CASH' && sale.totalPaise > 0 ? sale.shiftId || null : null;
    if (input.refundMethod === 'CASH' && sale.totalPaise > 0 && (sale.shiftId || orgId !== undefined)) {
      if (!shift || shift.status !== 'OPEN') throw new PbosPersistenceError('OPEN_REFUND_DRAWER_REQUIRED', 'Cash refunds require the original open drawer; use an authorized digital refund or reconcile a later drawer separately.', 409);
      const normalized = normalizeCanonicalShift(shift);
      const pointer = await tx.get<any>(C.activeShifts, cashierShiftKey(outletId, normalized.cashierUid, normalized.orgId));
      if (pointer?.shiftId !== normalized.id) throw new PbosPersistenceError('REFUND_SHIFT_SCOPE_CONFLICT', 'The refund drawer is no longer active.', 409);
      const funds = await readShiftDrawerCash(tx, normalized);
      if (funds.availablePaise < sale.totalPaise) throw new PbosPersistenceError('INSUFFICIENT_DRAWER_CASH', 'Refund exceeds the recorded cash available in this drawer.', 409);
    }
    const restored = sale.kdsStatus === 'NEW' || sale.preparationStateAtCancel === 'NEW';
    const allBills = await tx.list<PbosBillRecord>(C.bills, { field: 'outletId', value: outletId });
    const allOrders = await tx.list<PbosOrderRecord>(C.orders, { field: 'outletId', value: outletId });
    const now = new Date().toISOString();
    const inventory = new Map<string, PbosInventoryBatch>();
    if (restored) for (const allocation of bill.inventoryAllocations || []) {
      const id = `${outletId}__${allocation.ingredientCode}`;
      let batch = inventory.get(id) || await tx.get<PbosInventoryBatch>(C.inventory, id);
      if (!batch) throw new PbosPersistenceError('RETURN_INVENTORY_MISSING', 'Original inventory record is missing; refund requires reconciliation.', 409);
      batch = structuredClone(batch);
      const lot = batch.lots.find((l) => l.lotId === allocation.lotId);
      if (lot) { lot.remainingValuePaise = sumPaise([lot.remainingValuePaise ?? calculateBatchCostPaise(lot.quantity,lot.unitCostInr),allocation.consumedValuePaise ?? calculateBatchCostPaise(allocation.quantity,allocation.unitCostInr)]); lot.quantity = scaledToQuantity(quantityToScaled(lot.quantity)+quantityToScaled(allocation.quantity)); }
      else { const { ingredientCode, consumedValuePaise, ...originalLot } = allocation; batch.lots.push({...originalLot,remainingValuePaise:consumedValuePaise ?? calculateBatchCostPaise(allocation.quantity,allocation.unitCostInr)}); }
      batch.totalQuantity = batch.lots.filter((l) => !l.expiryDate || l.expiryDate.slice(0,10) >= now.slice(0,10)).reduce((sum, l) => sum + l.quantity, 0); batch.updatedAt = now; inventory.set(id, batch);
    }
    for (const [id, batch] of inventory) tx.set(C.inventory, id, batch);
    const entries = buildJournalEntriesForSaleCancellation({ sale, stockRestored: restored, postedBy: uid });
    for (const [index, entry] of entries.entries()) {
      const id = `credit_${bill.billId}_${index}`;
      // Original cancellation assumes one tender. Match the actual authorized refund method.
      if (sale.totalPaise > 0 && index === 0) for (const line of entry.lines) if (line.creditPaise === sale.totalPaise) {
        line.accountCode = input.refundMethod === 'CASH' ? '1010' : '1040';
        line.accountName = input.refundMethod === 'CASH' ? 'Cash in Hand (Sales Drawer)' : 'UPI & Card Clearing Receivable';
      }
      tx.create(C.journalEntries, id, { ...entry, id, date: now, outletId, ...(bill.orgId !== undefined ? { orgId: bill.orgId } : {}) });
    }
    const record: ReturnRefundRecord = { id: bill.billId, saleId: bill.billId, billNumber: bill.billNumber, branchId: outletId,
      reason: input.reason.trim().slice(0,500), refundMethod: input.refundMethod, amountPaise: sale.totalPaise,
      stockAction: restored ? 'STOCK_RESTORED' : 'WASTAGE_LOGGED', processedByUid: uid, processedByName: uid, createdAt: now };
    tx.create(C.creditNotes, bill.billId, { ...record, drawerAttributionVersion: 1, cashShiftId, outletId, ...(bill.orgId !== undefined ? { orgId: bill.orgId } : {}), creditNoteNumber: `CN-${bill.billNumber}` });
    tx.create(C.gstRegisters, `credit_${bill.billId}`, { outletId, ...(bill.orgId !== undefined ? { orgId: bill.orgId } : {}), billId: bill.billId, kind: 'credit_note',
      taxPaise: -sale.taxPaise, totalTaxPaise: -sale.taxPaise, cgstPaise: -splitGstPaise(sale.taxPaise).cgstPaise, sgstPaise: -splitGstPaise(sale.taxPaise).sgstPaise, netPaise: -(sale.totalPaise - sale.taxPaise), totalPaise: -sale.totalPaise, createdAt: now });
    const refundedBill: PbosBillRecord = { ...bill, paymentStatus: 'refunded', commercialSale: { ...sale,
      paymentStatus: 'REFUNDED', kdsStatus: 'CANCELLED', refundedAt: now, cancellationReason: record.reason, stockReversalApplied: record.stockAction } };
    tx.set(C.bills, bill.billId, refundedBill);
    if (shift?.status === 'OPEN') tx.set(C.shifts, sale.shiftId, { ...shift, ledgerRevision: (shift.ledgerRevision || 0) + 1 });
    tx.set(C.analytics, outletId, computeAnalyticsSnapshot(outletId, allBills.map((row) => row.id === bill.billId ? refundedBill : row.data), allOrders.map((row) => row.data)));
    tx.create(C.stockMovements, `return_${bill.billId}`, { outletId, billId: bill.billId, kind: record.stockAction,
      allocations: bill.inventoryAllocations || [], createdAt: now, recordedByUid: uid });
    tx.create(C.internalEvents, `refund_${bill.billId}`, { outletId, entityId: bill.billId, eventType: 'bill_refunded', createdAt: now,
      executionId: `refund_${bill.billId}`, workflow: 'bill_to_analytics', idempotencyKey: `refund_${bill.billId}`,
      status: 'completed', attempts: 1, summary: 'Credit note, accounting reversal and stock disposition committed.', relatedEntityId: bill.billId, executedAt: now });
    return record;
  });
}
export async function savePrinter(adapter: PbosPersistenceAdapter, outletId: string, input: Partial<ReceiptPrinterConfig>) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new PbosPersistenceError('INVALID_PRINTER_CONFIG', 'Printer configuration must be an object.', 422);
  }
  if (input.gatewayConnected === true) {
    throw new PbosPersistenceError('PRINTER_GATEWAY_REQUIRED', 'Gateway connectivity cannot be asserted by a client.', 422);
  }
  const allowedConnections = ['BLUETOOTH_CLASSIC', 'USB_SERIAL', 'BROWSER_PRINT', 'USB_ESC_POS'] as const;
  const rawConn = input.connectionType || DEFAULT_PRINTER.connectionType;
  if (!allowedConnections.includes(rawConn as any)) {
    throw new PbosPersistenceError(
      'INVALID_PRINTER_CONNECTION',
      'Supported printer connection modes are BLUETOOTH_CLASSIC, USB_SERIAL, and BROWSER_PRINT.',
      422
    );
  }
  const paperWidthMm = Number(input.paperWidthMm ?? DEFAULT_PRINTER.paperWidthMm);
  if (paperWidthMm !== 58 && paperWidthMm !== 80) {
    throw new PbosPersistenceError('INVALID_PAPER_WIDTH', 'Paper width must be 58mm or 80mm.', 422);
  }
  const densityRaw = input.printDensity !== undefined ? Number(input.printDensity) : DEFAULT_PRINTER.printDensity!;
  if (!Number.isInteger(densityRaw) || densityRaw < 1 || densityRaw > 8) {
    throw new PbosPersistenceError('INVALID_PRINT_DENSITY', 'Print density must be an integer between 1 and 8.', 422);
  }
  const feedLinesRaw =
    input.feedLinesBeforeCut !== undefined ? Number(input.feedLinesBeforeCut) : DEFAULT_PRINTER.feedLinesBeforeCut!;
  if (!Number.isInteger(feedLinesRaw) || feedLinesRaw < 0 || feedLinesRaw > 8) {
    throw new PbosPersistenceError('INVALID_FEED_LINES', 'Feed lines before cut must be between 0 and 8.', 422);
  }
  const autoCutMode = input.autoCutMode === 'FULL' ? 'FULL' : 'PARTIAL';
  const btAddress = String(input.bluetoothDeviceAddress || '').trim().toUpperCase();
  if (btAddress && !/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(btAddress)) {
    throw new PbosPersistenceError(
      'INVALID_BLUETOOTH_MAC',
      'Bluetooth MAC address must use XX:XX:XX:XX:XX:XX format.',
      422
    );
  }
  const allowedBauds = [9600, 19200, 38400, 57600, 115200];
  const usbBaudRate =
    input.usbBaudRate !== undefined ? Number(input.usbBaudRate) : (DEFAULT_PRINTER.usbBaudRate as number);
  if (!allowedBauds.includes(usbBaudRate)) {
    throw new PbosPersistenceError(
      'INVALID_USB_BAUD_RATE',
      'USB serial baud rate must be 9600, 19200, 38400, 57600, or 115200.',
      422
    );
  }
  const normalizedConnection = rawConn === 'USB_ESC_POS' ? 'USB_SERIAL' : rawConn;
  const usbVendorId =
    input.usbVendorId != null && String(input.usbVendorId) !== ''
      ? Number(input.usbVendorId)
      : null;
  const usbProductId =
    input.usbProductId != null && String(input.usbProductId) !== ''
      ? Number(input.usbProductId)
      : null;
  if (
    (usbVendorId !== null && (!Number.isInteger(usbVendorId) || usbVendorId < 0 || usbVendorId > 65535)) ||
    (usbProductId !== null && (!Number.isInteger(usbProductId) || usbProductId < 0 || usbProductId > 65535))
  ) {
    throw new PbosPersistenceError('INVALID_USB_IDS', 'USB Vendor ID and Product ID must be valid 16-bit integers.', 422);
  }

  const setting: ReceiptPrinterConfig & { outletId: string } = {
    ...DEFAULT_PRINTER,
    printerName: String(input.printerName || DEFAULT_PRINTER.printerName).trim().slice(0, 120) || DEFAULT_PRINTER.printerName,
    paperWidthMm: paperWidthMm as 58 | 80,
    connectionType: normalizedConnection,
    networkIp: '',
    headerEnglish: String(input.headerEnglish ?? DEFAULT_PRINTER.headerEnglish).slice(0, 200),
    headerTamil: String(input.headerTamil ?? DEFAULT_PRINTER.headerTamil).slice(0, 200),
    gstin: String(input.gstin ?? '').trim().slice(0, 20),
    footerNote: String(input.footerNote ?? DEFAULT_PRINTER.footerNote).slice(0, 300),
    autoPrintOnSale: Boolean(input.autoPrintOnSale),
    kickCashDrawer: normalizedConnection !== 'BROWSER_PRINT' && Boolean(input.kickCashDrawer),
    gatewayConnected: false,
    printDensity: densityRaw,
    autoCut: input.autoCut !== false,
    autoCutMode,
    feedLinesBeforeCut: feedLinesRaw,
    bluetoothDeviceAddress: btAddress,
    bluetoothDeviceName: String(input.bluetoothDeviceName || '').trim().slice(0, 120),
    usbVendorId,
    usbProductId,
    usbBaudRate: usbBaudRate as ReceiptPrinterConfig['usbBaudRate'],
    copies: input.copies === 2 ? 2 : 1,
    updatedAt: new Date().toISOString(),
    outletId,
  };
  await adapter.setDoc(C.posSettings, `${outletId}__printer`, setting);
  return setting;
}
