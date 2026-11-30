import { PBOS_FIRESTORE_COLLECTIONS as C, PbosPersistenceError, type PbosTransactionContext } from './pbos-firestore-store.ts';
import type { PbosBillRecord } from './pbos-internal-workflows.ts';
import { requirePaise, sumPaise, safeInteger } from './pbos-exact-money.ts';

/** Cash follows actual tenders and disbursements, including sales later refunded digitally. */
export async function readShiftDrawerCash(tx:PbosTransactionContext, shift:{id:string;orgId:number;outletId:string;openingCashPaise:number}) {
 const scoped=(row:any)=>row.orgId===shift.orgId&&row.outletId===shift.outletId;
 const bills=(await tx.list<PbosBillRecord>(C.bills,{field:'outletId',value:shift.outletId})).map(r=>r.data).filter(b=>scoped(b)&&b.commercialSale?.shiftId===shift.id);
 const notes=(await tx.list<any>(C.creditNotes,{field:'outletId',value:shift.outletId})).map(r=>r.data).filter(scoped);
 for(const bill of bills.filter(b=>b.paymentStatus==='refunded')) {
  const note=notes.find(n=>n.saleId===bill.billId);
  if(!note||note.drawerAttributionVersion!==1||note.amountPaise!==bill.commercialSale!.totalPaise||
   (note.refundMethod==='CASH'&&note.amountPaise>0&&note.cashShiftId!==shift.id)) {
   throw new PbosPersistenceError('SHIFT_RECONCILIATION_REQUIRED','A historical refund requires verified drawer attribution before further cash operations.',409);
  }
 }
 const cashReceivedPaise=sumPaise(bills.filter(b=>['confirmed','refunded'].includes(b.paymentStatus)).flatMap(b=>b.commercialSale!.paymentSplits.filter(p=>p.method==='CASH').map(p=>p.amountPaise)));
 const cashRefundsPaise=sumPaise(notes.filter(n=>n.cashShiftId===shift.id&&n.refundMethod==='CASH'&&n.drawerAttributionVersion===1).map(n=>n.amountPaise));
 const expenses=(await tx.list<any>(C.dailyExpenses,{field:'shiftId',value:shift.id})).map(r=>r.data).filter(e=>scoped(e)&&e.fundingAccountCode==='1010');
 const transfers=(await tx.list<any>(C.pettyCashEntries,{field:'shiftId',value:shift.id})).map(r=>r.data).filter(e=>scoped(e)&&e.type==='REPLENISH_TRANSFER'&&e.sourceAccount==='1010');
 const available= requirePaise(shift.openingCashPaise)+requirePaise(cashReceivedPaise)-requirePaise(cashRefundsPaise)-requirePaise(sumPaise(expenses.map(e=>e.amountPaise)))-requirePaise(sumPaise(transfers.map(e=>e.amountPaise)));
 return {cashReceivedPaise,cashRefundsPaise,availablePaise:safeInteger(available)};
}
