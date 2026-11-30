import { requirePaise, sumPaise, rupeesToPaise } from './pbos-exact-money.ts';
import { assertFinanceScope, sameScope, type FinanceContext } from './pbos-finance-scope.ts';
import crypto from 'node:crypto';
import { createBalancedJournalEntry } from '../domain/pos/engines/accountingEngine.ts';
import type { BankTransaction } from '../domain/pos/types/domain.ts';
import { PBOS_FIRESTORE_COLLECTIONS as C, PbosPersistenceError, type PbosPersistenceAdapter } from './pbos-firestore-store.ts';
import type { PbosBillRecord } from './pbos-internal-workflows.ts';

/** Statements are imported explicitly; a statement balance is never invented from sales. */
export async function importBankStatement(adapter: PbosPersistenceAdapter, outletId: string, uid: string,
  rows: Array<Pick<BankTransaction, 'bankAccountId' | 'date' | 'utr' | 'description' | 'amountPaise' | 'direction'>>, context?: FinanceContext) {
  if (context) { assertFinanceScope(context,['owner','accountant']); if(context.outletId!==outletId||context.uid!==uid) throw new PbosPersistenceError('FINANCE_SCOPE_DENIED','Scope mismatch',403); }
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
      const id = crypto.createHash('sha256').update(JSON.stringify([...(context?[context.orgId]:[]),outletId, row.bankAccountId, row.utr, row.direction])).digest('hex');
      if (seen.has(id)) throw new PbosPersistenceError('DUPLICATE_STATEMENT_ROW', 'Duplicate UTR in import.', 409);
      seen.add(id);
      const prior = await tx.get<BankTransaction & { outletId: string }>(C.bankTransactions, id);
      if (prior && (prior.amountPaise !== row.amountPaise || prior.date !== row.date)) throw new PbosPersistenceError('STATEMENT_CONFLICT', 'Previously imported UTR has different values.', 409);
      if (!prior) pending.push({ id, row });
    }
    for (const { id, row } of pending) { tx.create(C.bankTransactions, id, { ...row, id, outletId, ...(context?{orgId:context.orgId}:{}), status: 'UNMATCHED', importedByUid: uid }); inserted++; }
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
 const lock=crypto.createHash('sha256').update(JSON.stringify([c.orgId,c.outletId,billId,input.mode])).digest('hex');if(await tx.get(C.bankMatches,lock)||await tx.get(C.bankMatches,billId))throw new PbosPersistenceError('ALREADY_SETTLED','Tender already settled',409);locks.push(lock);amounts.push(amount);}
 const grossPaise=sumPaise(amounts),netPaise=statement.amountPaise;if(sumPaise([netPaise,input.gatewayFeePaise])!==grossPaise)throw new PbosPersistenceError('SETTLEMENT_MISMATCH','Net plus fee must equal gross',422);
 const row={orgId:c.orgId,outletId:c.outletId,statementId:input.statementId,billIds:[...resolved],lockIds:locks,mode:input.mode,batchRef:input.batchRef,grossPaise,gatewayFeePaise:input.gatewayFeePaise,netPaise,status:'CLEARED',reconciledBy:c.uid,reconciledAt:new Date().toISOString()};
 const journal=createBalancedJournalEntry({id:'settle_'+id,branchId:c.outletId,referenceId:input.batchRef,narration:'Verified gateway settlement',postedBy:c.uid,lines:[{accountCode:'1030',accountName:'Business Bank Account',debitPaise:netPaise,creditPaise:0},...(input.gatewayFeePaise?[{accountCode:'6500',accountName:'Gateway fees',debitPaise:input.gatewayFeePaise,creditPaise:0}]:[]),{accountCode:'1040',accountName:'UPI & Card Clearing Receivable',debitPaise:0,creditPaise:grossPaise}]});
 tx.create(C.journalEntries,journal.id,{...journal,orgId:c.orgId,outletId:c.outletId});for(const lock of locks)tx.create(C.bankMatches,lock,{orgId:c.orgId,outletId:c.outletId,settlementId:id});tx.set(C.bankTransactions,input.statementId,{...statement,status:'MATCHED',matchedLedgerRef:id});tx.create(C.bankSettlements,id,row);return row;
 });
}

/** Explicit CSV format: Date,UTR,Description,Amount,Type. Reject ambiguous rows. */
export function parseBankStatementCsv(csv: string, bankAccountId: string): Array<Pick<BankTransaction,'bankAccountId'|'date'|'utr'|'description'|'amountPaise'|'direction'>> {
 const fail=():never=>{throw new PbosPersistenceError('INVALID_STATEMENT','Invalid or ambiguous bank CSV row.',422);};
 const parse=(line:string)=>{const fields:string[]=[];let value='',quoted=false,closed=false;for(let i=0;i<line.length;i++){const ch=line[i];if(quoted){if(ch==='"'){if(line[i+1]==='"'){value+='"';i++;}else{quoted=false;closed=true;}}else value+=ch;}else if(ch===','){fields.push(value.trim());value='';closed=false;}else if(ch==='"'&&!value&&!closed){quoted=true;}else if(closed){if(ch.trim())fail();}else{if(ch==='"')fail();value+=ch;}}if(quoted)fail();fields.push(value.trim());return fields;};
 const lines=csv.replace(/^\uFEFF/,'').split(/\r?\n/).filter(x=>x.trim());
 if(!bankAccountId||lines.length<2||lines.length>101)fail();
 const headers=parse(lines[0]).map(x=>x.toLowerCase());
 if(headers.join(',')!=='date,utr,description,amount,type')fail();
 return lines.slice(1).map(line=>{const fields=parse(line);if(fields.length!==5)fail();const [date,utr,description,amount,type]=fields;const direction=type.toUpperCase();if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||!utr||!['CREDIT','DEBIT'].includes(direction))fail();let amountPaise=0;try{amountPaise=rupeesToPaise(amount);}catch{fail();}if(amountPaise<=0)fail();return {bankAccountId,date,utr,description,amountPaise,direction:direction as 'CREDIT'|'DEBIT'};});
}

/** Reverse an exact scoped batch via a new journal; retain original audit records. */
export async function revertBankMatch(a:PbosPersistenceAdapter,c:FinanceContext,statementId:string,reason:string) {
 assertFinanceScope(c,['owner','accountant']);
 if(!statementId||typeof reason!=='string'||!reason.trim())throw new PbosPersistenceError('INVALID_REVERSAL','A statement and reason are required.',422);
 return a.runTransaction(async tx=>{
  const fail=():never=>{throw new PbosPersistenceError('SETTLEMENT_REVERSAL_CONFLICT','Settlement requires manual reconciliation.',409);};
  const st=await tx.get<any>(C.bankTransactions,statementId);
  if(!sameScope(st,c)||st.status!=='MATCHED'||!st.matchedLedgerRef)fail();
  const id=st.matchedLedgerRef;const batch=await tx.get<any>(C.bankSettlements,id);const original=await tx.get<any>(C.journalEntries,'settle_'+id);
  if(!sameScope(batch,c)||batch.status!=='CLEARED'||batch.statementId!==statementId||!sameScope(original,c)||original.id!=='settle_'+id||!Array.isArray(batch.lockIds)||!batch.lockIds.length||new Set(batch.lockIds).size!==batch.lockIds.length||!Array.isArray(original.lines))fail();
  if(st.amountPaise!==batch.netPaise||sumPaise([batch.netPaise,batch.gatewayFeePaise])!==batch.grossPaise)fail();
  const expected=[['1030',batch.netPaise,0],...(batch.gatewayFeePaise?[['6500',batch.gatewayFeePaise,0]]:[]),['1040',0,batch.grossPaise]];
  if(original.lines.length!==expected.length||expected.some(([code,d,k])=>!original.lines.some((l:any)=>l.accountCode===code&&l.debitPaise===d&&l.creditPaise===k)))fail();
  for(const lock of batch.lockIds){const row=await tx.get<any>(C.bankMatches,lock);if(!sameScope(row,c)||row.settlementId!==id)fail();}
  const reversalId='reverse_settle_'+id;if(await tx.get(C.journalEntries,reversalId))fail();
  const reversal=createBalancedJournalEntry({id:reversalId,branchId:c.outletId,referenceId:id,narration:reason.trim().slice(0,500),postedBy:c.uid,lines:original.lines.map((l:any)=>({accountCode:l.accountCode,accountName:l.accountName,debitPaise:l.creditPaise,creditPaise:l.debitPaise}))});
  const now=new Date().toISOString();const updated={...st,status:'UNMATCHED',matchedLedgerRef:null,lastReversedSettlementId:id};
  tx.create(C.journalEntries,reversal.id,{...reversal,orgId:c.orgId,outletId:c.outletId});
  for(const lock of batch.lockIds)tx.delete(C.bankMatches,lock);
  tx.set(C.bankSettlements,id,{...batch,status:'REVERSED',reversalJournalId:reversalId,reversedAt:now,reversedBy:c.uid,reversalReason:reason.trim().slice(0,500)});
  tx.set(C.bankTransactions,statementId,updated);return updated;
 });
}
