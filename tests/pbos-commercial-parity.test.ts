import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePosTotals as original } from './original-pos/src/engines/posEngine.ts';
import { buildReceiptPdfDocument } from '../src/domain/pos/engines/posEngine.ts';
import { priceCommercialCheckout } from '../src/services/pbos-commercial-pricing.ts';
import { getPbosOperationalState, recordBillAndRunWorkflows, syncOfflineBillsBatch, confirmBillPayment } from '../src/services/pbos-internal-workflows.ts';
import { holdCart, refundCommercialBill, posWorkspace } from '../src/services/pbos-pos-service.ts';
import { createInMemoryPbosAdapter, PBOS_FIRESTORE_COLLECTIONS as C } from '../src/services/pbos-firestore-store.ts';
import type { Product } from '../src/domain/pos/types/domain.ts';
import { importBankStatement, matchBankSettlement } from '../src/services/pbos-bank-reconciliation.ts';

const product: Product = { id: 'product-1', sku: 'PG-001', barcode: '1', name: 'Test coffee', tamilName: 'காபி', category: 'coffee',
  pricePaise: 6000, taxRatePercent: 5, taxInclusive: true, packagingCostPaise: 0, description: '', allergens: [], isVeg: true,
  available: true, department: 'BEVERAGE', modifiers: [{ id: 'extra', name: 'Extra', tamilName: 'கூடுதல்', pricePaise: 725 }],
  sizeOptions: [{ variant: 'LARGE', label: 'Large', pricePaise: 9000 }] };
const row = (p: Product) => ({ sku: p.sku, name: p.name, tamilName: p.tamilName, category: p.category, priceInr: p.pricePaise / 100,
  commercialProduct: p, unitCostInr: 0, grossMarginPct: 0, availability: 'in_stock' as const, availableOnWebsite: true,
  descriptionEn: '', descriptionTa: '', isSignature: false, imageUrl: '', recipeId: null, recipeVersion: 1, outletId: 'valayapatty-main', updatedAt: '' });

test('canonical pricing matches original integer paise engine across inclusive/exclusive taxes, modifiers, sizes and rounding', () => {
  for (const taxInclusive of [true, false]) for (const discount of [0, 7.5, 33, 100]) for (const qty of [1, 3, 17]) {
    const p = { ...product, taxInclusive };
    const expected = original([{ product: p, qty, selectedModifiers: p.modifiers, sizeVariant: 'LARGE' }], discount, 0);
    const actual = priceCommercialCheckout([row(p)], { lines: [{ sku: p.sku, qty, modifierIds: ['extra'], sizeVariant: 'LARGE' }],
      orderType: 'TAKEAWAY', discountPercent: discount, tenders: [] }, false);
    // Original POS has no line-level discount allocation. Preserve exact zero-discount
    // parity; for discounted invoices verify canonical fiscal reconciliation instead.
    if (discount === 0) assert.deepEqual(actual.totals, expected);
    else {
      const totals = actual.totals;
      assert.equal(totals.subtotalPaise, expected.subtotalPaise);
      assert.equal(totals.discountPaise, expected.discountPaise);
      assert.equal(totals.items.reduce((sum, item) => sum + item.taxPaise, 0), totals.taxPaise);
      assert.equal(totals.items.reduce((sum, item) => sum + item.lineTotalPaise, 0), totals.totalPaise);
      assert.equal(totals.subtotalPaise - totals.discountPaise + totals.taxPaise, totals.totalPaise);
      assert.ok(totals.items.every((item) => item.taxPaise >= 0 && item.lineTotalPaise >= item.taxPaise));
    }
  }
});

test('browser prices and unknown modifiers cannot alter authoritative catalog totals; split tenders must reconcile exactly', () => {
  const checkout = { lines: [{ sku: product.sku, qty: 1 }], orderType: 'DINE_IN' as const, discountPercent: 0,
    tenders: [{ method: 'CASH' as const, amountPaise: 2000 }, { method: 'UPI' as const, amountPaise: 4000 }] };
  assert.equal(priceCommercialCheckout([row(product)], checkout, true).totals.totalPaise, 6000);
  assert.throws(() => priceCommercialCheckout([row(product)], { ...checkout, tenders: [{ method: 'CASH', amountPaise: 5999 }] }, true));
  assert.throws(() => priceCommercialCheckout([row(product)], { ...checkout, lines: [{ sku: product.sku, qty: 1, modifierIds: ['forged'] }] }, true));
});

async function fixture() {
  const adapter = createInMemoryPbosAdapter(); await getPbosOperationalState('valayapatty-main', { adapter });
  await adapter.setDoc(C.menuCatalog, 'valayapatty-main__PG-001', row(product)); return adapter;
}
function bill(key: string, heldBillId?: string) {
  return { outletId: 'valayapatty-main', items: [{ sku: 'PG-001', qty: 1 }], paymentMode: 'split' as const,
    paymentStatus: 'confirmed' as const, idempotencyKey: key, createdByUid: 'cashier-a', createdByRole: 'cashier',
    commercial: { lines: [{ sku: 'PG-001', qty: 1 }], orderType: 'DINE_IN' as const, discountPercent: 0,
      tenders: [{ method: 'CASH' as const, amountPaise: 2000 }, { method: 'UPI' as const, amountPaise: 4000 }], heldBillId } };
}
test('held bill checkout, invoice/GST/journals and refund commit once in the existing canonical ledger', async () => {
  const adapter = await fixture();
  const held = await holdCart(adapter, 'valayapatty-main', 'cashier-a', { id: 'held-one', label: 'Table 1', orderType: 'DINE_IN',
    discountPercent: 0, lines: [{ productId: product.id, qty: 1, modifierIds: [] }] });
  const args = { ...bill('held-checkout', held.id), adapter };
  const [one, two] = await Promise.all([recordBillAndRunWorkflows(args), recordBillAndRunWorkflows(args)]);
  assert.equal(one.bill.billId, two.bill.billId); assert.equal(one.bill.grandTotalInr, 60);
  assert.equal((await adapter.queryDocs(C.bills)).length, 1);
  const journals = await adapter.queryDocs<any>(C.journalEntries);
  assert.ok(journals.length >= 1); for (const { data } of journals) assert.equal(data.totalDebitPaise, data.totalCreditPaise);
  assert.equal((await adapter.getDoc<any>(C.heldBills, held.id))?.status, 'billed');
  await assert.rejects(recordBillAndRunWorkflows({ ...bill('another-key', held.id), adapter }), (e: any) => e.code === 'HELD_BILL_CONFLICT');
  const credits = await Promise.all([1,2].map(() => refundCommercialBill(adapter, 'valayapatty-main', 'manager-a', {
    billId: one.bill.billId, reason: 'Test return', refundMethod: 'CASH' })));
  assert.equal(credits[0].id, credits[1].id); assert.equal((await adapter.queryDocs(C.creditNotes)).length, 1);
  assert.equal((await adapter.getDoc<any>(C.bills, one.bill.billId))?.paymentStatus, 'refunded');
  const workspace = await posWorkspace(adapter, 'valayapatty-main');
  assert.equal('cogsPaise' in workspace.sales[0], false);
  assert.equal('fifoCostPaise' in workspace.sales[0].items[0], false);
});
test('offline canonical checkout preserves advanced price selections and pending confirmation posts journal once', async () => {
  const adapter = await fixture(); const request = bill('offline-commercial');
  const result = await syncOfflineBillsBatch({ adapter, offlineBills: [{ ...request, offlineCreatedAt: new Date().toISOString(), paymentStatus: 'pending' }] });
  assert.equal(result.bills[0].commercialSale?.totalPaise, 6000); assert.equal((await adapter.queryDocs(C.journalEntries)).length, 0);
  const billId = result.bills[0].billId;
  await Promise.all([confirmBillPayment({ adapter, billId }), confirmBillPayment({ adapter, billId })]);
  assert.equal((await adapter.queryDocs(C.gstRegisters)).length, 1);
});

test('bank settlement matches actual split tenders once, enforces outlet isolation and rejects amount conflicts', async () => {
  const adapter = await fixture(); const sale = await recordBillAndRunWorkflows({ ...bill('bank-sale'), adapter });
  const rows = [{ bankAccountId: 'fixture-bank', date: '2026-11-28', utr: 'UTR-fixture', description: 'Test settlement', amountPaise: 4000, direction: 'CREDIT' as const }];
  assert.equal((await importBankStatement(adapter, 'valayapatty-main', 'manager', rows)).inserted, 1);
  assert.equal((await importBankStatement(adapter, 'valayapatty-main', 'manager', rows)).duplicates, 1);
  const statement = (await adapter.queryDocs<any>(C.bankTransactions))[0];
  await assert.rejects(matchBankSettlement(adapter, 'other-outlet', 'manager', statement.id, [sale.bill.billId]));
  const results = await Promise.all([1,2].map(() => matchBankSettlement(adapter, 'valayapatty-main', 'manager', statement.id, [sale.bill.billNumber])));
  assert.equal(results[0].status, 'MATCHED');
  assert.equal((await adapter.queryDocs(C.bankMatches)).length, 1);
  const entries = await adapter.queryDocs<any>(C.journalEntries);
  assert.equal(entries.filter((entry) => entry.id.startsWith('settle_')).length, 1);
});

test('FIFO and FEFO select different historical lots, block expiry, and preserve allocations for refund reversal', async () => {
  for (const rotationPolicy of ['FIFO','FEFO'] as const) {
    const adapter = await fixture();
    const recipes = await adapter.queryDocs<any>(C.recipes); const recipe = recipes.find((r) => r.data.sku === 'PG-001')!;
    const ingredient = recipe.data.bomIngredients[0];
    await adapter.setDoc(C.recipes, recipe.id, { ...recipe.data, bomIngredients: [{ ...ingredient, qtyPerUnit: 1 }] });
    const inventoryId = `valayapatty-main__${ingredient.ingredientCode}`;
    const inventory = (await adapter.getDoc<any>(C.inventory, inventoryId))!;
    await adapter.setDoc(C.inventory, inventoryId, { ...inventory, rotationPolicy, totalQuantity: 106, lots: [
      { lotId: 'expired', quantity: 100, unitCostInr: 1, purchasedAt: '2019-01-01', expiryDate: '2020-01-01' },
      { lotId: 'old', quantity: 3, unitCostInr: 10, purchasedAt: '2020-01-01', expiryDate: '2099-01-01' },
      { lotId: 'new', quantity: 3, unitCostInr: 20, purchasedAt: '2025-01-01', expiryDate: '2090-01-01' },
    ] });
    const result = await recordBillAndRunWorkflows({ ...bill(`rotation-${rotationPolicy}`), adapter });
    expectAllocation(result.bill.inventoryAllocations!, rotationPolicy === 'FIFO' ? 'old' : 'new');
    assert.equal((await adapter.getDoc<any>(C.inventory, inventoryId))?.quarantinedQuantity, 100);
    await refundCommercialBill(adapter, 'valayapatty-main', 'manager', { billId: result.bill.billId, reason: 'Before preparation', refundMethod: 'CASH' });
    assert.equal((await adapter.getDoc<any>(C.inventory, inventoryId))?.totalQuantity, 6);
  }
  function expectAllocation(allocations: Array<{ lotId: string }>, expected: string) { assert.deepEqual(allocations.map((a) => a.lotId), [expected]); }
});

test('original receipt PDF adapter paginates long committed invoices rather than clipping items', async () => {
  const adapter = await fixture(); const result = await recordBillAndRunWorkflows({ ...bill('pdf-layout'), adapter });
  const sale = result.bill.commercialSale!;
  const pdf = buildReceiptPdfDocument({ ...sale, items: Array.from({ length: 80 }, () => sale.items[0]) });
  assert.ok(pdf.getNumberOfPages() >= 3);
  assert.ok(pdf.output('arraybuffer').byteLength > 1000);
});

for (const paymentStatus of ['confirmed', 'pending'] as const) for (const prepared of [false, true]) {
  test(`fully discounted ${paymentStatus} sale posts consumed stock cost and ${prepared ? 'wastage' : 'restored stock'} without a fictitious cash refund`, async () => {
    const adapter = await fixture();
    const recipe = (await adapter.queryDocs<any>(C.recipes)).find(r => r.data.sku === 'PG-001')!;
    const ingredient = recipe.data.bomIngredients[0];
    await adapter.setDoc(C.recipes, recipe.id, { ...recipe.data, bomIngredients: [{ ...ingredient, qtyPerUnit: 1 }] });
    const inventoryId = `valayapatty-main__${ingredient.ingredientCode}`;
    const inventory = (await adapter.getDoc<any>(C.inventory, inventoryId))!;
    await adapter.setDoc(C.inventory, inventoryId, { ...inventory, totalQuantity: 2, lots: [
      { lotId: 'promotion-lot', quantity: 2, remainingValuePaise: 2000, unitCostInr: 10, purchasedAt: '2025-01-01', expiryDate: '2099-01-01' },
    ] });
    const args = bill(`promotion-${paymentStatus}-${prepared}`);
    const result = await recordBillAndRunWorkflows({ ...args, paymentMode: 'cash', paymentStatus,
      commercial: { ...args.commercial, discountPercent: 100, tenders: [] }, adapter });
    assert.equal(result.bill.commercialSale!.totalPaise, 0);
    assert.equal(result.bill.commercialSale!.cogsPaise, 1000);
    if (paymentStatus === 'pending') {
      assert.equal((await adapter.queryDocs(C.journalEntries)).length, 0);
      await confirmBillPayment({ billId: result.bill.billId, outletId: 'valayapatty-main', adapter });
    }
    const paid = (await adapter.getDoc<any>(C.bills, result.bill.billId))!;
    if (prepared) await adapter.setDoc(C.bills, paid.billId, { ...paid, commercialSale: { ...paid.commercialSale, kdsStatus: 'PREPARING' } });
    const posted = await adapter.queryDocs<any>(C.journalEntries);
    assert.equal(posted.length, 1); assert.equal(posted[0].data.totalDebitPaise, 1000);
    assert.equal(posted[0].data.lines[0].accountCode, '5000');
    await refundCommercialBill(adapter, 'valayapatty-main', 'manager', { billId: paid.billId, reason: 'Fixture promotion return', refundMethod: 'CASH' });
    const journals = await adapter.queryDocs<any>(C.journalEntries);
    assert.equal(journals.length, 2);
    for (const row of journals) {
      assert.equal(row.data.totalDebitPaise, row.data.totalCreditPaise);
      assert.equal(row.data.lines.some((line: any) => ['1010','1040'].includes(line.accountCode)), false);
    }
    const restored = await adapter.getDoc<any>(C.inventory, inventoryId);
    assert.equal(restored.totalQuantity, prepared ? 1 : 2);
    assert.equal(restored.lots[0].remainingValuePaise, prepared ? 1000 : 2000);
    assert.equal(journals[1].data.lines[0].accountCode, prepared ? '5100' : '1200');
  });
}

test('canonical checkout rejects zero and negative BOM quantities without posting a bill', async () => {
 for (const qtyPerUnit of [0,-1]) {
  const adapter=await fixture();
  const recipe=(await adapter.queryDocs<any>(C.recipes)).find(r=>r.data.sku==='PG-001')!;
  await adapter.setDoc(C.recipes,recipe.id,{...recipe.data,bomIngredients:[{...recipe.data.bomIngredients[0],qtyPerUnit}]});
  await assert.rejects(recordBillAndRunWorkflows({...bill('invalid-bom'),adapter}),(e:any)=>e.code==='INVALID_BOM_QUANTITY');
  assert.equal((await adapter.queryDocs(C.bills)).length,0);
  assert.equal((await adapter.queryDocs(C.journalEntries)).length,0);
 }
});

test('counter-only policy rejects even authorized credit before creating a sale',async()=>{
 const adapter=await fixture();
 const {setCustomerCreditPolicy}=await import('../src/services/pbos-credit-authorization.ts');
 const context={orgId:1,outletId:'valayapatty-main',uid:'owner',role:'owner',authorizedOutletIds:['valayapatty-main']};
 await setCustomerCreditPolicy(adapter,context,{customerId:'credit-fixture',limitPaise:10000,enabled:true});
 const base=bill('credit-disabled');
 await assert.rejects(recordBillAndRunWorkflows({...base,adapter,orgId:1,createdByUid:'owner',createdByRole:'owner',sourceChannel:'pos_counter',paymentStatus:'pending',commercial:{...base.commercial,tenders:[]},authorizedCredit:{context,customerId:'credit-fixture'}}),(e:any)=>e.code==='INVALID_CREDIT_CHECKOUT');
 assert.equal((await adapter.queryDocs(C.bills)).length,0);
 assert.equal((await adapter.queryDocs(C.journalEntries)).length,0);
 assert.equal((await adapter.queryDocs(C.gstRegisters)).length,0);
 const paid=await recordBillAndRunWorkflows({...bill('paid-counter'),adapter,sourceChannel:'pos_counter'});
 assert.equal(paid.bill.paymentStatus,'confirmed');
 assert.equal(paid.bill.commercialSale?.paymentStatus,'PAID');
});

test('counter applied tenders reject overflow, malformed arrays and pending overpayment',()=>{
 const checkout={lines:[{sku:product.sku,qty:1}],orderType:'DINE_IN' as const,discountPercent:0,tenders:[]};
 for(const tenders of [null,{},[{method:'CASH',amountPaise:6001}],[{method:'UPI',amountPaise:Number.MAX_SAFE_INTEGER},{method:'CARD',amountPaise:Number.MAX_SAFE_INTEGER}],[{method:'CASH',amountPaise:0.5}]]){
  assert.throws(()=>priceCommercialCheckout([row(product)],{...checkout,tenders:tenders as any},false));
 }
 assert.equal(priceCommercialCheckout([row(product)],{...checkout,tenders:[{method:'CASH',amountPaise:2000}]},false).payment.paidPaise,2000);
 assert.throws(()=>priceCommercialCheckout([row(product)],checkout,true));
});

test('unpaid counter cancellation is atomic, replay safe and cannot be confirmed',async()=>{
 const adapter=await fixture();
 const base=bill('cancel-unpaid');
 const pending=await recordBillAndRunWorkflows({...base,adapter,orgId:1,sourceChannel:'pos_counter',paymentStatus:'pending',commercial:{...base.commercial,tenders:[]}});
 const {cancelPendingCounterBill}=await import('../src/services/pbos-internal-workflows.ts');
 const scope={orgId:1,outletId:'valayapatty-main',uid:'cashier-a'};
 const cancelled=await cancelPendingCounterBill(adapter,scope,pending.bill.billId);
 assert.equal(cancelled.paymentStatus,'cancelled');
 assert.equal((await cancelPendingCounterBill(adapter,scope,pending.bill.billId)).cancelledAt,cancelled.cancelledAt);
 await assert.rejects(confirmBillPayment({adapter,billId:pending.bill.billId,tenders:base.commercial.tenders}));
 assert.equal((await adapter.queryDocs(C.journalEntries)).length,0);
 assert.equal((await adapter.queryDocs(C.gstRegisters)).length,0);
});

test('cancelled pending checkout reopens held cart for a fresh paid checkout',async()=>{
 const adapter=await fixture();
 const held=await holdCart(adapter,'valayapatty-main','cashier-a',{id:'held-cancel',label:'Counter',orderType:'DINE_IN',discountPercent:0,lines:[{productId:product.id,qty:1,modifierIds:[]}]},1);
 assert.equal((await adapter.getDoc<any>(C.heldBills,held.id))?.orgId,1);
 const {cancelHeldCart}=await import('../src/services/pbos-pos-service.ts');
 await assert.rejects(cancelHeldCart(adapter,'valayapatty-main',held.id,'cashier-a',2));
 const foreign=bill('foreign-held-checkout',held.id);
 await assert.rejects(recordBillAndRunWorkflows({...foreign,adapter,orgId:2,sourceChannel:'pos_counter',paymentStatus:'pending',commercial:{...foreign.commercial,tenders:[]}}), (err:any)=>err.code==='HELD_BILL_CONFLICT');
 assert.equal((await adapter.getDoc<any>(C.heldBills,held.id))?.status,'held');
 const base=bill('held-pending',held.id);
 const pending=await recordBillAndRunWorkflows({...base,adapter,orgId:1,sourceChannel:'pos_counter',paymentStatus:'pending',commercial:{...base.commercial,tenders:[]}});
 const {cancelPendingCounterBill}=await import('../src/services/pbos-internal-workflows.ts');
 await cancelPendingCounterBill(adapter,{orgId:1,outletId:'valayapatty-main',uid:'cashier-a'},pending.bill.billId);
 assert.equal((await adapter.getDoc<any>(C.heldBills,held.id))?.status,'held');
 const paid=await recordBillAndRunWorkflows({...bill('held-paid-after-cancel',held.id),adapter,orgId:1});
 assert.equal(paid.bill.paymentStatus,'confirmed');
 assert.equal((await adapter.getDoc<any>(C.heldBills,held.id))?.billId,paid.bill.billId);
 assert.equal((await adapter.queryDocs(C.gstRegisters)).length,1);
});

test('pending cancellation restores exact FIFO lot value once and refreshes availability',async()=>{
 const adapter=await fixture();
 const recipe=(await adapter.queryDocs<any>(C.recipes)).find(r=>r.data.sku==='PG-001')!;
 const ingredient=recipe.data.bomIngredients[0];
 await adapter.setDoc(C.recipes,recipe.id,{...recipe.data,bomIngredients:[{...ingredient,qtyPerUnit:1}]});
 const id='valayapatty-main__'+ingredient.ingredientCode;
 const inventory=(await adapter.getDoc<any>(C.inventory,id))!;
 await adapter.setDoc(C.inventory,id,{...inventory,rotationPolicy:'FIFO',totalQuantity:1,affectedSkus:['PG-001'],lots:[{lotId:'cancel-lot',quantity:1,remainingValuePaise:1000,unitCostInr:10,purchasedAt:'2025-01-01',expiryDate:'2099-01-01'}]});
 const base=bill('fifo-cancel');
 const pending=await recordBillAndRunWorkflows({...base,adapter,orgId:1,sourceChannel:'pos_counter',paymentStatus:'pending',commercial:{...base.commercial,tenders:[]}});
 assert.equal((await adapter.getDoc<any>(C.inventory,id))?.totalQuantity,0);
 const {cancelPendingCounterBill}=await import('../src/services/pbos-internal-workflows.ts');
 const scope={orgId:1,outletId:'valayapatty-main',uid:'cashier-a'};
 await Promise.all([cancelPendingCounterBill(adapter,scope,pending.bill.billId),cancelPendingCounterBill(adapter,scope,pending.bill.billId)]);
 const restored=await adapter.getDoc<any>(C.inventory,id);
 assert.equal(restored.totalQuantity,1);
 assert.equal(restored.lots.find((l:any)=>l.lotId==='cancel-lot').remainingValuePaise,1000);
 assert.notEqual((await adapter.getDoc<any>(C.menuCatalog,'valayapatty-main__PG-001'))?.availability,'sold_out');
});

test('cash audit is durable, replay safe and never inflates applied cash',async()=>{
 const adapter=await fixture();
 const base=bill('cash-audit');
 const args={...base,adapter,commercial:{...base.commercial,cashReceivedPaise:5000}};
 const first=await recordBillAndRunWorkflows(args);
 assert.deepEqual(first.bill.cashAudit,{receivedPaise:5000,appliedPaise:2000,changePaise:3000});
 const replay=await recordBillAndRunWorkflows(args);
 assert.equal(replay.bill.billId,first.bill.billId);
 await assert.rejects(recordBillAndRunWorkflows({...args,commercial:{...args.commercial,cashReceivedPaise:6000}}));
 assert.equal((await adapter.queryDocs(C.bills)).length,1);
 assert.equal((await adapter.queryDocs(C.gstRegisters)).length,1);
});

test('counter retry across transport preserves original stock and rejects changed checkout',async()=>{
 const adapter=await fixture();
 const recipe=(await adapter.queryDocs<any>(C.recipes)).find(r=>r.data.sku==='PG-001')!;
 const ingredient=recipe.data.bomIngredients[0];
 await adapter.setDoc(C.recipes,recipe.id,{...recipe.data,bomIngredients:[{...ingredient,qtyPerUnit:1}]});
 const id='valayapatty-main__'+ingredient.ingredientCode;
 const inventory=(await adapter.getDoc<any>(C.inventory,id))!;
 await adapter.setDoc(C.inventory,id,{...inventory,totalQuantity:2,lots:[{lotId:'retry-lot',quantity:2,remainingValuePaise:2000,unitCostInr:10,purchasedAt:'2025-01-01',expiryDate:'2099-01-01'}]});
 const args={...bill('transport-retry'),adapter,sourceChannel:'pos_counter' as const};
 const first=await recordBillAndRunWorkflows(args);
 const second=await recordBillAndRunWorkflows({...args,sourceChannel:'pos_offline'});
 assert.equal(second.bill.billId,first.bill.billId);
 await assert.rejects(recordBillAndRunWorkflows({...args,commercial:{...args.commercial,tenders:[{method:'CASH',amountPaise:6000}]}}),(e:any)=>e.code==='CHECKOUT_REPLAY_CONFLICT');
 assert.equal((await adapter.getDoc<any>(C.inventory,id))?.totalQuantity,1);
 assert.equal((await adapter.queryDocs(C.bills)).length,1);
});
