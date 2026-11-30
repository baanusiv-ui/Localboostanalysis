import { createBalancedJournalEntry } from '../domain/pos/engines/accountingEngine.ts';
import crypto from 'node:crypto';
import { PBOS_FIRESTORE_COLLECTIONS as C, PbosPersistenceError, type PbosPersistenceAdapter } from './pbos-firestore-store.ts';
import { requirePaise, sumPaise } from './pbos-exact-money.ts';
import { assertFinanceScope, sameScope, type FinanceContext } from './pbos-finance-scope.ts';
export async function recordPettyCashEntry(a:PbosPersistenceAdapter,c:FinanceContext,input:{entryId:string;type:'REPLENISH_TRANSFER'|'PETTY_EXPENSE';amountPaise:number;sourceAccount:string;category?:string;note?:string;shiftId?:string}) {
 assertFinanceScope(c,['owner','manager','accountant']);requirePaise(input.amountPaise);
 if(!input.amountPaise||!['REPLENISH_TRANSFER','PETTY_EXPENSE'].includes(input.type)||!input.entryId||!['1010','1030','1020'].includes(input.sourceAccount)||(input.type==='PETTY_EXPENSE'&&input.sourceAccount!=='1020')||(input.type==='REPLENISH_TRANSFER'&&input.sourceAccount==='1020')) throw new PbosPersistenceError('INVALID_PETTY_ENTRY','Invalid petty cash entry',422);
 const id=crypto.createHash('sha256').update(JSON.stringify([c.orgId,c.outletId,input.entryId])).digest('hex');
 return a.runTransaction(async tx=>{
 const prior=await tx.get<any>(C.pettyCashEntries,id);if(prior) throw new PbosPersistenceError('DUPLICATE_PETTY_ENTRY','Entry already recorded',409);
 const shift = input.shiftId || input.sourceAccount === '1010' ? await tx.get<any>(C.cashierShifts,input.shiftId||'missing') : null;
 if((input.shiftId||input.sourceAccount==='1010')&&(!sameScope(shift,c)||shift.status!=='OPEN'))throw new PbosPersistenceError('INVALID_SHIFT','Open scoped shift required',409);
 const rows=(await tx.list<any>(C.pettyCashEntries,{field:'outletId',value:c.outletId})).map(x=>x.data).filter(x=>sameScope(x,c));
 const row={orgId:c.orgId,outletId:c.outletId,type:input.type,amountPaise:input.amountPaise,sourceAccount:input.sourceAccount,category:input.category||'',note:input.note||'',shiftId:input.shiftId||null,createdBy:c.uid,createdAt:new Date().toISOString()};
 const all=[...rows,row];const totalExpensesPaise=sumPaise(all.filter(x=>x.type==='PETTY_EXPENSE').map(x=>x.amountPaise));const replenished=sumPaise(all.filter(x=>x.type==='REPLENISH_TRANSFER').map(x=>x.amountPaise));if(totalExpensesPaise>replenished)throw new PbosPersistenceError('INSUFFICIENT_PETTY_CASH','Insufficient petty cash',409);
 const transfer=input.type==='REPLENISH_TRANSFER';
 const journal=createBalancedJournalEntry({id:'petty_'+id,branchId:c.outletId,referenceId:id,narration:input.type,postedBy:c.uid,lines:[{accountCode:transfer?'1020':'6400',accountName:transfer?'Petty Cash':'Operating Expenses',debitPaise:input.amountPaise,creditPaise:0},{accountCode:input.sourceAccount,accountName:input.sourceAccount==='1010'?'Sales Drawer':input.sourceAccount==='1030'?'Business Bank':'Petty Cash',debitPaise:0,creditPaise:input.amountPaise}]});
 tx.create(C.journalEntries,journal.id,{...journal,orgId:c.orgId,outletId:c.outletId});tx.create(C.pettyCashEntries,id,row);
 if(shift)tx.set(C.cashierShifts,input.shiftId!,{...shift,ledgerRevision:(shift.ledgerRevision||0)+1});
 return {entryId:id,...row,totalExpensesPaise,balancePaise:replenished-totalExpensesPaise};
 });
}
