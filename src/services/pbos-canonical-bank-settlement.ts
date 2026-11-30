import { requirePaise, sumPaise } from './pbos-exact-money.ts';
import { assertFinanceScope, sameScope, type FinanceContext } from './pbos-finance-scope.ts';
import crypto from 'node:crypto';
import { createBalancedJournalEntry } from '../domain/pos/engines/accountingEngine.ts';
import { PBOS_FIRESTORE_COLLECTIONS as C, PbosPersistenceError, type PbosPersistenceAdapter } from './pbos-firestore-store.ts';

export async function reconcileBankBatch(adapter:PbosPersistenceAdapter,c:FinanceContext,input:{batchRef:string;mode:'UPI'|'CARD';statementId:string;billIds:string[];gatewayFeePaise:number}) {
 assertFinanceScope(c,['owner','accountant']);requirePaise(input.gatewayFeePaise);
 if(!input.batchRef||!['UPI','CARD'].includes(input.mode)||!Array.isArray(input.billIds)||!input.billIds.length||input.billIds.length>100||new Set(input.billIds).size!==input.billIds.length)throw new PbosPersistenceError('INVALID_BATCH','Invalid settlement batch',422);
 const id=crypto.createHash('sha256').update(JSON.stringify([c.orgId,c.outletId,input.mode,input.batchRef])).digest('hex');
 return adapter.runTransaction(async tx=>{
 const statement=await tx.get<any>(C.bankTransactions,input.statementId);
 if(!sameScope(statement,c)||statement.direction!=='CREDIT'||statement.status!=='UNMATCHED')throw new PbosPersistenceError('INVALID_STATEMENT','Unmatched scoped statement required',409);
 if(await tx.get(C.bankSettlements,id))throw new PbosPersistenceError('DUPLICATE_BATCH','Batch already reconciled',409);
 const amounts:number[]=[];const locks:string[]=[];const resolved = new Set<string>();
 for(const reference of input.billIds){let bill=await tx.get<any>(C.bills,reference);
 if(!bill){const candidates=(await tx.list<any>(C.bills,{field:'billNumber',value:reference})).map(r=>r.data).filter(r=>sameScope(r,c));if(candidates.length===1)bill=candidates[0];}
 if(!sameScope(bill,c)||bill.paymentStatus!=='confirmed'||!bill.commercialSale||!bill.billId)throw new PbosPersistenceError('INVALID_BILL','Scoped paid bill required',409);
 const billId=bill.billId;if(resolved.has(billId))throw new PbosPersistenceError('DUPLICATE_BILL','Same invoice selected twice',422);resolved.add(billId);
 const amount=sumPaise(bill.commercialSale.paymentSplits.filter((t:any)=>t.method===input.mode).map((t:any)=>t.amountPaise));if(!amount)throw new PbosPersistenceError('INVALID_TENDER','Missing batch tender',422);
 const lock=crypto.createHash('sha256').update(JSON.stringify([c.orgId,c.outletId,billId,input.mode])).digest('hex');if(await tx.get(C.bankMatches,lock)||await tx.get(C.bankMatches,billId))throw new PbosPersistenceError('ALREADY_SETTLED','Tender already settled',409);locks.push(lock);locks.push(billId);amounts.push(amount);}
 const grossPaise=sumPaise(amounts),netPaise=statement.amountPaise;requirePaise(netPaise);if(!netPaise)throw new PbosPersistenceError('INVALID_STATEMENT','Positive bank deposit required',422);if(sumPaise([netPaise,input.gatewayFeePaise])!==grossPaise)throw new PbosPersistenceError('SETTLEMENT_MISMATCH','Net plus fee must equal gross',422);
 const row={statementId:input.statementId,lockIds:locks,billIds:[...resolved],orgId:c.orgId,outletId:c.outletId,mode:input.mode,batchRef:input.batchRef,grossPaise,gatewayFeePaise:input.gatewayFeePaise,netPaise,status:'CLEARED',reconciledBy:c.uid,reconciledAt:new Date().toISOString()};
 const journal=createBalancedJournalEntry({id:'settle_'+id,branchId:c.outletId,referenceId:input.batchRef,narration:'Verified gateway settlement',postedBy:c.uid,lines:[{accountCode:'1030',accountName:'Business Bank Account',debitPaise:netPaise,creditPaise:0},...(input.gatewayFeePaise?[{accountCode:'6500',accountName:'Gateway fees',debitPaise:input.gatewayFeePaise,creditPaise:0}]:[]),{accountCode:'1040',accountName:'UPI & Card Clearing Receivable',debitPaise:0,creditPaise:grossPaise}]});
 tx.create(C.journalEntries,journal.id,{...journal,orgId:c.orgId,outletId:c.outletId});for(const lock of locks)tx.create(C.bankMatches,lock,{orgId:c.orgId,outletId:c.outletId,settlementId:id});tx.set(C.bankTransactions,input.statementId,{...statement,status:'MATCHED',matchedLedgerRef:id,settlementKind:'CANONICAL_BATCH'});tx.create(C.bankSettlements,id,row);return row;
 });
}

/** Reverse only a fully linked canonical batch; historical incomplete records require review. */
export async function reverseCanonicalBankBatch(adapter:PbosPersistenceAdapter,c:FinanceContext,id:string,reason:string) {
  assertFinanceScope(c,['owner','accountant']);
  if(typeof reason!=='string'||!reason.trim()||reason.length>500)throw new PbosPersistenceError('INVALID_REVERSAL','Provide a reversal reason',422);
  return adapter.runTransaction(async tx=>{
    const row=await tx.get<any>(C.bankSettlements,id);
    if(!sameScope(row,c)||row.status!=='CLEARED'||!row.statementId||!Array.isArray(row.lockIds)||!row.lockIds.length)throw new PbosPersistenceError('REVERSAL_REVIEW_REQUIRED','Fully linked cleared batch required',409);
    const statement=await tx.get<any>(C.bankTransactions,row.statementId);
    if(!sameScope(statement,c)||statement.status!=='MATCHED'||statement.matchedLedgerRef!==id||statement.settlementKind!=='CANONICAL_BATCH')throw new PbosPersistenceError('REVERSAL_CONFLICT','Statement linkage mismatch',409);
    const original=await tx.get<any>(C.journalEntries,'settle_'+id);
    if(!sameScope(original,c)||!Array.isArray(original.lines))throw new PbosPersistenceError('REVERSAL_CONFLICT','Original journal missing',409);
    for(const lock of row.lockIds){const match=await tx.get<any>(C.bankMatches,lock);if(!sameScope(match,c)||match.settlementId!==id)throw new PbosPersistenceError('REVERSAL_CONFLICT','Settlement lock mismatch',409);}
    const journal=createBalancedJournalEntry({id:'reverse_settle_'+id,branchId:c.outletId,referenceId:id,narration:reason.trim(),postedBy:c.uid,lines:original.lines.map((line:any)=>({accountCode:line.accountCode,accountName:line.accountName,debitPaise:line.creditPaise,creditPaise:line.debitPaise}))});
    tx.create(C.journalEntries,journal.id,{...journal,orgId:c.orgId,outletId:c.outletId});
    for(const lock of row.lockIds)tx.delete(C.bankMatches,lock);
    tx.set(C.bankTransactions,row.statementId,{...statement,status:'UNMATCHED',matchedLedgerRef:null,settlementKind:null});
    const updated={...row,status:'REVERSED',reversalReason:reason.trim(),reversedBy:c.uid,reversedAt:new Date().toISOString(),reversalJournalId:journal.id};
    tx.set(C.bankSettlements,id,updated);return updated;
  });
}
