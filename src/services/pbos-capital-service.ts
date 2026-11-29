import crypto from 'node:crypto';
import { PBOS_FIRESTORE_COLLECTIONS as C, PbosPersistenceError, type PbosPersistenceAdapter } from './pbos-firestore-store.ts';
import { assertFinanceScope, sameScope, type FinanceContext } from './pbos-finance-scope.ts';
import { createBalancedJournalEntry } from '../domain/pos/engines/accountingEngine.ts';
import type { FixedAsset, InvestmentRecord } from '../domain/pos/types/domain.ts';

type Scoped = { orgId:number; outletId:string; journalId:string; bankAccountId:string; fingerprint:string };
export type CapitalRecord = Omit<InvestmentRecord,'ownershipPercent'|'interestRatePercent'> & Scoped & { businessDate:string; ownershipPercent:null; interestRatePercent:null; lastActionDate?:string };
export type AssetRecord = FixedAsset & Scoped & { createdAt:string; createdBy:string; qrPayload:string; retiredAt?:string; lastActionDate?:string; depreciationPeriods?:string[] };
export interface CapitalPostingInput {
  idempotencyKey:string; kind:'OWNER_CAPITAL'|'PARTNER_CAPITAL'|'BUSINESS_LOAN'|'ASSET_PURCHASE';
  name:string; amountPaise:number; businessDate:string; bankAccountId:string;
  category?:string; usefulLifeYears?:number; depreciationMethod?:'SLM'|'WDV'; warrantyUntil?:string;
}
function fail(code:string,message:string,status=422):never { throw new PbosPersistenceError(code,message,status); }
function date(value:unknown) {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)fail('INVALID_CAPITAL_DATE','A valid business date is required.');
  return value;
}
/** Bank-funded, explicitly recorded transactions only. No opening balances or estimated returns. */
export async function postCapitalRecord(a:PbosPersistenceAdapter,c:FinanceContext,input:CapitalPostingInput) {
  assertFinanceScope(c,['owner','accountant']);
  if(!input||!['OWNER_CAPITAL','PARTNER_CAPITAL','BUSINESS_LOAN','ASSET_PURCHASE'].includes(input.kind)||typeof input.name!=='string'||!input.name.trim()||input.name.length>200||typeof input.idempotencyKey!=='string'||!/^[a-zA-Z0-9_.:-]{1,128}$/.test(input.idempotencyKey)||!Number.isSafeInteger(input.amountPaise)||input.amountPaise<=0||typeof input.bankAccountId!=='string'||!input.bankAccountId)fail('INVALID_CAPITAL_RECORD','Provide a name, bank account, stable operation key and positive integer paise.');
  const businessDate=date(input.businessDate); const asset=input.kind==='ASSET_PURCHASE';
  if(asset && (typeof input.category!=='string'||!input.category.trim()||input.category.length>120||!Number.isInteger(input.usefulLifeYears)||input.usefulLifeYears!<1||input.usefulLifeYears!>100||!['SLM','WDV'].includes(input.depreciationMethod!)))fail('INVALID_ASSET','Provide category, useful life (1–100 years) and depreciation method.');
  const warrantyUntil=asset&&input.warrantyUntil?date(input.warrantyUntil):'';
  if(warrantyUntil&&warrantyUntil<businessDate)fail('INVALID_ASSET','Warranty cannot end before acquisition.');
  const normalized={kind:input.kind,name:input.name.trim(),amountPaise:input.amountPaise,businessDate,bankAccountId:input.bankAccountId,
    category:asset?input.category!.trim():null,usefulLifeYears:asset?input.usefulLifeYears!:null,depreciationMethod:asset?input.depreciationMethod!:null,warrantyUntil};
  const id=crypto.createHash('sha256').update(JSON.stringify([c.orgId,c.outletId,input.idempotencyKey])).digest('hex');
  const fingerprint=crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
  return a.runTransaction(async tx=>{
    // One operation namespace across both record types prevents an altered retry changing its kind.
    const journalId=`capital_${id}`;
    const prior=await tx.get<any>(C.idempotency,journalId);
    if(prior){if(!sameScope(prior,c)||prior.fingerprint!==fingerprint)fail('CAPITAL_CONFLICT','Operation already posted with different details.',409);
      const row=await tx.get<CapitalRecord|AssetRecord>(asset?C.fixedAssets:C.investments,id);
      if(!row||!sameScope(row,c))fail('CAPITAL_RECONCILIATION_REQUIRED','Posted record is missing.',409);return row;}
    const bank=await tx.get<any>(C.bankAccounts,input.bankAccountId);
    if(!sameScope(bank,c))fail('BANK_ACCOUNT_NOT_FOUND','Choose a registered account at this outlet.',404);
    const createdAt=new Date().toISOString();
    const base={id,branchId:c.outletId,orgId:c.orgId,outletId:c.outletId,journalId,bankAccountId:input.bankAccountId,fingerprint,createdAt,createdBy:c.uid};
    const row:CapitalRecord|AssetRecord=asset?{...base,name:normalized.name,category:normalized.category!,qrLabel:`PBOS-ASSET-${id}`,qrPayload:`pbos:asset:${c.orgId}:${encodeURIComponent(c.outletId)}:${id}`,purchaseDate:businessDate,purchaseCostPaise:input.amountPaise,usefulLifeYears:normalized.usefulLifeYears!,depreciationMethod:normalized.depreciationMethod!,accumulatedDepreciationPaise:0,warrantyUntil,status:'OPERATIONAL'}:
      {...base,investorName:normalized.name,type:input.kind as CapitalRecord['type'],principalPaise:input.amountPaise,recoveredPaise:0,ownershipPercent:null,interestRatePercent:null,businessDate};
    const otherCode=asset?'1500':input.kind==='BUSINESS_LOAN'?'2300':'3000';
    const journal=createBalancedJournalEntry({id:journalId,branchId:c.outletId,referenceId:id,narration:`${input.kind}: ${normalized.name}`,postedBy:c.uid,lines:[
      {accountCode:asset?otherCode:'1030',accountName:asset?'Fixed assets':'Business bank account',debitPaise:input.amountPaise,creditPaise:0},
      {accountCode:asset?'1030':otherCode,accountName:asset?'Business bank account':input.kind==='BUSINESS_LOAN'?'Business loans payable':'Owner and partner capital',debitPaise:0,creditPaise:input.amountPaise}]});
    tx.create(asset?C.fixedAssets:C.investments,id,row);
    tx.create(C.journalEntries,journalId,{...journal,date:businessDate,orgId:c.orgId,outletId:c.outletId});
    tx.create(C.idempotency,journalId,{...base,fingerprint,kind:input.kind});
    tx.create(C.internalEvents,journalId,{executionId:journalId,orgId:c.orgId,outletId:c.outletId,eventType:'capital_posted',workflow:'capital_to_accounting',idempotencyKey:input.idempotencyKey,status:'completed',attempts:1,summary:'Capital register and balanced journal committed.',relatedEntityId:id,executedAt:createdAt,actorUid:c.uid,journalId,createdAt});
    return row;
  });
}
export async function getCapitalRegister(a:PbosPersistenceAdapter,c:FinanceContext) {
  assertFinanceScope(c,['owner','accountant','administrator','manager']);
  return a.runTransaction(async tx=>({scope:{orgId:c.orgId,outletId:c.outletId},
    investments:(await tx.list<CapitalRecord>(C.investments,{field:'outletId',value:c.outletId})).map(r=>r.data).filter(r=>sameScope(r,c)),
    assets:(await tx.list<AssetRecord>(C.fixedAssets,{field:'outletId',value:c.outletId})).map(r=>r.data).filter(r=>sameScope(r,c)),
    actions:(await tx.list<CapitalAction>(C.capitalActions,{field:'outletId',value:c.outletId})).map(r=>r.data).filter(r=>sameScope(r,c)).sort((a,b)=>a.businessDate.localeCompare(b.businessDate)||a.id.localeCompare(b.id)),
    banks:(await tx.list<any>(C.bankAccounts,{field:'outletId',value:c.outletId})).map(r=>r.data).filter(r=>sameScope(r,c)).map(r=>({id:r.id,bankName:r.bankName,accountMasked:r.accountMasked}))}));
}
export type CapitalRegister=Awaited<ReturnType<typeof getCapitalRegister>>;

export interface CapitalActionInput {
  idempotencyKey:string; recordId:string; kind:'CAPITAL_DRAWING'|'LOAN_REPAYMENT'|'DEPRECIATION'|'ASSET_RETIREMENT';
  businessDate:string; reason:string; amountPaise:number; bankAccountId?:string; period?:string;
}
export interface CapitalAction extends Omit<CapitalActionInput,'bankAccountId'|'period'> {
  bankAccountId:string|null; period:string|null;
  id:string; orgId:number; outletId:string; journalId:string; fingerprint:string; approvedBy:string; createdAt:string;
}
/** Explicit authorized postings. Retirement is a zero-proceeds write-off, never a disguised taxable sale. */
export async function postCapitalAction(a:PbosPersistenceAdapter,c:FinanceContext,input:CapitalActionInput) {
  assertFinanceScope(c,['owner','accountant']);
  if(!input||!['CAPITAL_DRAWING','LOAN_REPAYMENT','DEPRECIATION','ASSET_RETIREMENT'].includes(input.kind)||typeof input.idempotencyKey!=='string'||!/^[a-zA-Z0-9_.:-]{1,128}$/.test(input.idempotencyKey)||typeof input.recordId!=='string'||!/^[a-f0-9]{64}$/.test(input.recordId)||typeof input.reason!=='string'||!input.reason.trim()||input.reason.length>1000||!Number.isSafeInteger(input.amountPaise)||input.amountPaise<0)fail('INVALID_CAPITAL_ACTION','Provide a record, reason, operation key and integer paise.');
  const businessDate=date(input.businessDate);const asset=['DEPRECIATION','ASSET_RETIREMENT'].includes(input.kind);
  if(input.kind!=='ASSET_RETIREMENT'&&input.amountPaise===0)fail('INVALID_CAPITAL_ACTION','A positive amount is required.');
  if(input.kind==='ASSET_RETIREMENT'&&input.amountPaise!==0)fail('INVALID_CAPITAL_ACTION','Retirement is a zero-proceeds write-off. Asset sales require a taxable disposal workflow.');
  if(input.kind==='DEPRECIATION'&&(typeof input.period!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.period)||input.period!==businessDate.slice(0,7)))fail('INVALID_DEPRECIATION_PERIOD','Select the posting month matching the business date.');
  if(!asset&&(typeof input.bankAccountId!=='string'||!input.bankAccountId))fail('BANK_ACCOUNT_REQUIRED','Choose the bank account used for payment.');
  const normalized={recordId:input.recordId,kind:input.kind,businessDate,reason:input.reason.trim(),amountPaise:input.amountPaise,bankAccountId:asset?null:input.bankAccountId!,period:input.kind==='DEPRECIATION'?input.period!:null};
  const id=crypto.createHash('sha256').update(JSON.stringify([c.orgId,c.outletId,'action',input.idempotencyKey])).digest('hex');
  const fingerprint=crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
  return a.runTransaction(async tx=>{
    const prior=await tx.get<any>(C.capitalActions,id);
    if(prior){if(!sameScope(prior,c)||prior.fingerprint!==fingerprint)fail('CAPITAL_CONFLICT','Operation has different posted details.',409);return prior as CapitalAction;}
    const collection=asset?C.fixedAssets:C.investments;
    const record=await tx.get<any>(collection,input.recordId);
    if(!sameScope(record,c)||record.id!==input.recordId)fail('CAPITAL_RECORD_NOT_FOUND','Record does not belong to this outlet.',404);
    const acquisition=asset?record.purchaseDate:record.businessDate;
    if(typeof acquisition!=='string'||businessDate<acquisition||businessDate<(record.lastActionDate||acquisition))fail('CAPITAL_DATE_CONFLICT','Posting cannot precede acquisition or a later posted action.',409);
    if(!asset){const bank=await tx.get<any>(C.bankAccounts,input.bankAccountId!);if(!sameScope(bank,c))fail('BANK_ACCOUNT_NOT_FOUND','Bank account belongs to a different outlet.',404);}
    const lines:{accountCode:string;accountName:string;debitPaise:number;creditPaise:number}[]=[];
    const add=(code:string,name:string,debit:number,credit:number)=>{if(debit||credit)lines.push({accountCode:code,accountName:name,debitPaise:debit,creditPaise:credit});};
    let updated:any={...record,lastActionDate:businessDate};
    if(!asset){
      if(input.kind==='LOAN_REPAYMENT'?record.type!=='BUSINESS_LOAN':!['OWNER_CAPITAL','PARTNER_CAPITAL'].includes(record.type))fail('CAPITAL_ACTION_MISMATCH','Action does not match the recorded funding type.',409);
      if(!Number.isSafeInteger(record.principalPaise)||!Number.isSafeInteger(record.recoveredPaise)||record.principalPaise<=0||record.recoveredPaise<0||record.recoveredPaise>record.principalPaise)fail('CAPITAL_RECONCILIATION_REQUIRED','Principal or recovery balance requires reconciliation.',409);
      if(input.amountPaise>record.principalPaise-record.recoveredPaise)fail('RECOVERY_EXCEEDS_PRINCIPAL','Payment exceeds unrecovered principal.',409);
      updated.recoveredPaise=record.recoveredPaise+input.amountPaise;
      add(input.kind==='LOAN_REPAYMENT'?'2300':'3000',input.kind==='LOAN_REPAYMENT'?'Business loans payable':'Owner and partner capital',input.amountPaise,0);
      add('1030','Business bank account',0,input.amountPaise);
    }else{
      if(record.retiredAt)fail('ASSET_RETIRED','This asset has already been retired.',409);
      if(!Number.isSafeInteger(record.purchaseCostPaise)||!Number.isSafeInteger(record.accumulatedDepreciationPaise)||record.purchaseCostPaise<=0||record.accumulatedDepreciationPaise<0||record.accumulatedDepreciationPaise>record.purchaseCostPaise)fail('ASSET_RECONCILIATION_REQUIRED','Asset book value requires reconciliation.',409);
      const book=record.purchaseCostPaise-record.accumulatedDepreciationPaise;
      if(input.kind==='DEPRECIATION'){
        if((record.depreciationPeriods||[]).includes(input.period))fail('DEPRECIATION_ALREADY_POSTED','This month already has an approved depreciation posting.',409);
        if(input.amountPaise>book)fail('DEPRECIATION_EXCEEDS_BOOK','Depreciation cannot exceed the remaining book value.',409);
        updated={...updated,accumulatedDepreciationPaise:record.accumulatedDepreciationPaise+input.amountPaise,depreciationPeriods:[...(record.depreciationPeriods||[]),input.period]};
        add('6600','Approved depreciation expense',input.amountPaise,0);add('1590','Accumulated depreciation',0,input.amountPaise);
      }else{
        updated.retiredAt=businessDate;
        add('1590','Accumulated depreciation',record.accumulatedDepreciationPaise,0);add('6800','Asset retirement loss',book,0);add('1500','Fixed assets',0,record.purchaseCostPaise);
      }
    }
    const journalId=`capital_action_${id}`;const createdAt=new Date().toISOString();
    const journal=createBalancedJournalEntry({id:journalId,branchId:c.outletId,referenceId:input.recordId,narration:`${input.kind}: ${normalized.reason}`,postedBy:c.uid,lines});
    const row:CapitalAction={...normalized,id,idempotencyKey:input.idempotencyKey,orgId:c.orgId,outletId:c.outletId,journalId,fingerprint,approvedBy:c.uid,createdAt};
    tx.set(collection,input.recordId,updated);tx.create(C.capitalActions,id,row);
    tx.create(C.journalEntries,journalId,{...journal,date:businessDate,orgId:c.orgId,outletId:c.outletId});
    tx.create(C.internalEvents,journalId,{executionId:journalId,orgId:c.orgId,outletId:c.outletId,eventType:'capital_action_posted',workflow:'capital_to_accounting',idempotencyKey:input.idempotencyKey,status:'completed',attempts:1,summary:'Approved capital action and balanced journal committed.',relatedEntityId:input.recordId,executedAt:createdAt,actorUid:c.uid,journalId,createdAt});
    return row;
  });
}
