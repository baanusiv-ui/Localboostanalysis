/** Production adapter for the original POS engine at c29e923a4c6134b9fddd0bfacb7490b06ecf0606.
 * No seed data, browser context or client-supplied prices enter this boundary.
 */
import { calculatePosTotals, validateSplitPayments } from '../domain/pos/engines/posEngine.ts';
import type { Product, PaymentSplit, ProductSizeVariant, OrderType } from '../domain/pos/types/domain.ts';
import type { PbosMenuProductCatalogEntry } from './pbos-internal-workflows.ts';
import { PbosPersistenceError } from './pbos-firestore-store.ts';

export interface CommercialLineRequest {
  sku: string;
  qty: number;
  sizeVariant?: ProductSizeVariant;
  modifierIds?: string[];
  substitutionOverrides?: Record<string, string>;
}
export interface CommercialCheckout {
  lines: CommercialLineRequest[];
  orderType: OrderType;
  discountPercent: number;
  tenders: PaymentSplit[];
  tableNumber?: string;
  heldBillId?: string;
  cashReceivedPaise?: number;
}
export function scopedCatalog<T extends PbosMenuProductCatalogEntry>(rows: T[], outletId: string): T[] {
  const bySku = new Map<string, T>();
  // Unscoped legacy catalog belongs only to the original outlet, not every branch.
  for (const item of rows) if (!item.outletId && outletId === 'valayapatty-main') bySku.set(item.sku, item);
  for (const item of rows) if (item.outletId === outletId) bySku.set(item.sku, item);
  return [...bySku.values()];
}
export function catalogProduct(item: PbosMenuProductCatalogEntry): Product {
  if (item.commercialProduct) return { ...item.commercialProduct,
    available: item.commercialProduct.available && item.availability !== 'sold_out' };
  return { id: item.sku, sku: item.sku, barcode: '', name: item.name, tamilName: item.tamilName,
    category: item.category, pricePaise: legacyRupeesToPaise(item.priceInr), taxRatePercent: 5,
    taxInclusive: false, packagingCostPaise: 0, description: item.descriptionEn, allergens: [],
    isVeg: true, available: item.availability !== 'sold_out', department: 'BEVERAGE', modifiers: [],
    imageUrl: item.imageUrl, recipeId: item.recipeId || undefined };
}
function legacyRupeesToPaise(value: number): number {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value));
  if (!match) invalid('Legacy catalog price must have at most two decimal places.');
  const paise = BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0'));
  if (paise > BigInt(Number.MAX_SAFE_INTEGER)) invalid('Monetary overflow.');
  return Number(paise);
}
function invalid(message: string): never { throw new PbosPersistenceError('INVALID_COMMERCIAL_CHECKOUT', message, 422); }
export function priceCommercialCheckout(catalog: PbosMenuProductCatalogEntry[], request: CommercialCheckout, confirmed: boolean) {
  if (!request || !Array.isArray(request.lines) || !request.lines.length || request.lines.length > 100) invalid('Choose 1–100 bill lines.');
  if (!['DINE_IN','TAKEAWAY','DELIVERY','QR_TABLE','ONLINE'].includes(request.orderType)) invalid('Invalid order type.');
  if (!Number.isFinite(request.discountPercent) || request.discountPercent < 0 || request.discountPercent > 100) invalid('Discount must be between 0 and 100 percent.');
  const bySku = new Map(catalog.map((item) => [item.sku, item]));
  const lines = request.lines.map((line) => {
    if (!line || typeof line.sku !== 'string') invalid('Each line requires an outlet catalog SKU.');
    const row = bySku.get(line.sku);
    if (!row) invalid(`SKU '${line.sku}' is not configured for this outlet.`);
    const product = catalogProduct(row);
    if (!product.available || product.sku !== row.sku) invalid(`SKU '${line.sku}' is unavailable.`);
    if (!Number.isSafeInteger(line.qty) || line.qty < 1 || line.qty > 500) invalid('Quantity must be an integer from 1 to 500.');
    for (const value of [product.pricePaise, ...product.modifiers.map((m) => m.pricePaise), ...(product.sizeOptions || []).map((s) => s.pricePaise)]) {
      if (!Number.isSafeInteger(value) || value < 0 || value > 1_000_000_000) invalid('Catalog prices must be non-negative integer paise.');
    }
    if (!Number.isFinite(product.taxRatePercent) || product.taxRatePercent < 0 || product.taxRatePercent > 28 || typeof product.taxInclusive !== 'boolean') invalid('Invalid catalog GST configuration.');
    const ids = line.modifierIds || [];
    if (!Array.isArray(ids) || new Set(ids).size !== ids.length || ids.some((id) => !product.modifiers.some((m) => m.id === id))) invalid('Unknown or duplicate modifier.');
    const sizeVariant = line.sizeVariant || 'REGULAR';
    if (!['SMALL','REGULAR','LARGE'].includes(sizeVariant) ||
      (sizeVariant !== 'REGULAR' && !product.sizeOptions?.some((size) => size.variant === sizeVariant))) invalid('Size is not configured.');
    if (Object.keys(line.substitutionOverrides || {}).length) invalid('Substitutions require an approved BOM adapter before checkout.');
    return { product, qty: line.qty, selectedModifiers: product.modifiers.filter((m) => ids.includes(m.id)), sizeVariant };
  });
  const totals = calculatePosTotals(lines, request.discountPercent, 0);
  if (![totals.subtotalPaise, totals.discountPaise, totals.taxPaise, totals.totalPaise].every(Number.isSafeInteger)) invalid('Monetary overflow.');
  const tenders = request.tenders === undefined ? [] : request.tenders;
  const payment = validateCounterTenders(totals.totalPaise,tenders,confirmed);
  const cashAudit=validateCashAudit(tenders,request.cashReceivedPaise,confirmed);
  return { totals, lines, payment, tenders,cashAudit };
}

/** Internal credit quote only. Authorization and exposure must be read and
 * checked in the canonical billing transaction before posting any sale. */
export function priceCommercialCreditCheckout(catalog:PbosMenuProductCatalogEntry[],request:CommercialCheckout,credit:{limitPaise:number;existingExposurePaise:number}){
 const priced=priceCommercialCheckout(catalog,request,false);
 const {totalPaise}=priced.totals;
 const paid=priced.tenders.reduce((sum,t)=>sum+BigInt(t.amountPaise),0n);
 if(!Number.isSafeInteger(credit.limitPaise)||credit.limitPaise<=0||!Number.isSafeInteger(credit.existingExposurePaise)||credit.existingExposurePaise<0)invalid('Invalid authorized credit limit or exposure.');
 const outstanding=BigInt(totalPaise)-paid;
 if(outstanding<=0n)invalid('Credit checkout requires a positive unpaid balance.');
 if(BigInt(credit.existingExposurePaise)+outstanding>BigInt(credit.limitPaise))invalid('Customer credit limit exceeded.');
 return {...priced,paidPaise:Number(paid),outstandingPaise:Number(outstanding)};
}

/** Applied amounts only; physical cash received and change are not sales revenue. */
export function validateCounterTenders(totalPaise:number,tenders:PaymentSplit[],confirmed:boolean){
 if(!Number.isSafeInteger(totalPaise)||totalPaise<0||!Array.isArray(tenders)||tenders.length>10||tenders.some(t=>!t||!['CASH','UPI','CARD','ONLINE'].includes(t.method)||!Number.isSafeInteger(t.amountPaise)||t.amountPaise<=0))invalid('Invalid payment tenders.');
 const paid=tenders.reduce((sum,t)=>sum+BigInt(t.amountPaise),0n);
 if(paid>BigInt(totalPaise)||(confirmed&&paid!==BigInt(totalPaise)))invalid('Applied tenders must not exceed the bill total and confirmed payments must match it exactly.');
 return validateSplitPayments(totalPaise,tenders);
}

export function validateCashAudit(tenders:PaymentSplit[],received:number|undefined,confirmed:boolean){
 if(received===undefined)return undefined;
 const applied=tenders.filter(t=>t.method==='CASH').reduce((n,t)=>n+BigInt(t.amountPaise),0n);
 if(!confirmed||!Number.isSafeInteger(received)||received<0||BigInt(received)<applied||(applied===0n&&received!==0))invalid('Invalid confirmed cash received amount.');
 return {receivedPaise:received,appliedPaise:Number(applied),changePaise:received-Number(applied)};
}
