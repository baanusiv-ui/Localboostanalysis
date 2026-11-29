import crypto from 'node:crypto';
import { PBOS_FIRESTORE_COLLECTIONS as C, PbosPersistenceError, type PbosPersistenceAdapter } from './pbos-firestore-store.ts';
import { requirePaise, sumPaise, safeInteger } from './pbos-exact-money.ts';
import { assertFinanceScope, sameScope, type FinanceContext } from './pbos-finance-scope.ts';
const roles = ['cashier','owner','manager','accountant'];
function own(row:any,c:FinanceContext) { if (!sameScope(row,c) || (c.role.toLowerCase()==='cashier' && row.cashierId!==c.uid)) throw new PbosPersistenceError('SHIFT_NOT_FOUND','Shift not found',404); }
function visible(row:any,c:FinanceContext) { if(c.role.toLowerCase()!=='cashier') return row; if(row.status==='CLOSED') return {shiftId:row.shiftId,status:row.status,variancePaise:row.variancePaise,closedAt:row.closedAt}; const {expectedCashPaise,expectedUpiPaise,expectedCardPaise,variancePaise,...rest}=row; return rest; }
export async function openCashierShift(a:PbosPersistenceAdapter,c:FinanceContext,openingFloatPaise:number) {
 assertFinanceScope(c,['cashier','owner','manager']); requirePaise(openingFloatPaise);
 const shiftId=crypto.randomUUID(), openedAt=new Date().toISOString();
 return a.runTransaction(async tx=>{
 const lock=crypto.createHash('sha256').update(JSON.stringify([c.orgId,c.outletId,c.uid])).digest('hex');
 const prior=await tx.get<any>(C.cashierShifts,'active_'+lock);
 if(prior) throw new PbosPersistenceError('SHIFT_ALREADY_OPEN','Shift already open',409);
 const row={shiftId,orgId:c.orgId,outletId:c.outletId,cashierId:c.uid,cashierName:c.uid,status:'OPEN',openingFloatPaise,expectedCashPaise:openingFloatPaise,expectedUpiPaise:0,expectedCardPaise:0,countedCashPaise:null,variancePaise:null,openedAt,closedAt:null,closedBy:null};
 tx.create(C.cashierShifts,shiftId,row);tx.create(C.cashierShifts,'active_'+lock,{orgId:c.orgId,outletId:c.outletId,shiftId,cashierId:c.uid});return visible(row,c);
 });
}
export async function getCashierShift(a:PbosPersistenceAdapter,c:FinanceContext,id:string) {assertFinanceScope(c,roles);const row=await a.getDoc<any>(C.cashierShifts,id);own(row,c);if(!['OPEN','CLOSED'].includes(row.status)) throw new PbosPersistenceError('SHIFT_NOT_FOUND','Shift not found',404);return visible(row,c);}
export async function closeCashierShift(a:PbosPersistenceAdapter,c:FinanceContext,id:string,countedCashPaise:number) {
 assertFinanceScope(c,['cashier','owner','manager']);requirePaise(countedCashPaise);
 return a.runTransaction(async tx=>{
 const row=await tx.get<any>(C.cashierShifts,id);own(row,c);if(row.status!=='OPEN') throw new PbosPersistenceError('SHIFT_NOT_OPEN','Shift not open',409);
 const closedAt=new Date().toISOString();
 const bills=(await tx.list<any>(C.bills,{field:'outletId',value:c.outletId})).map(x=>x.data).filter(b=>sameScope(b,c)&&b.commercialSale?.cashierUid===row.cashierId&&(b.commercialSale.shiftId===id||(!b.commercialSale.shiftId&&b.createdAt>=row.openedAt&&b.createdAt<=closedAt)));
 if(bills.some(b=>b.paymentStatus!=='confirmed')) throw new PbosPersistenceError('SHIFT_RECONCILIATION_REQUIRED','Resolve pending or refunded bills before closing',409);
 const tenders=bills.flatMap(b=>b.commercialSale.paymentSplits);
 const total=(method:string)=>sumPaise(tenders.filter(t=>t.method===method).map(t=>t.amountPaise));
 const transfers=(await tx.list<any>(C.pettyCashEntries,{field:'outletId',value:c.outletId})).map(x=>x.data).filter(x=>sameScope(x,c)&&x.shiftId===id&&x.type==='REPLENISH_TRANSFER'&&x.sourceAccount==='1010');
 const expectedCashPaise=safeInteger(requirePaise(sumPaise([row.openingFloatPaise,total('CASH')]))-requirePaise(sumPaise(transfers.map(x=>x.amountPaise))));
 const next={...row,status:'CLOSED',expectedCashPaise,expectedUpiPaise:total('UPI'),expectedCardPaise:total('CARD'),countedCashPaise,variancePaise:safeInteger(requirePaise(countedCashPaise)-BigInt(expectedCashPaise)),closedAt,closedBy:c.uid};
 const lock=crypto.createHash('sha256').update(JSON.stringify([c.orgId,c.outletId,row.cashierId])).digest('hex');
 tx.set(C.cashierShifts,id,next);tx.delete(C.cashierShifts,'active_'+lock);return visible(next,c);
 });
}
