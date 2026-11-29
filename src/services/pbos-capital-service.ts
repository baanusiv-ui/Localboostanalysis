import crypto from 'node:crypto';
import { PBOS_FIRESTORE_COLLECTIONS as C, PbosPersistenceError, type PbosPersistenceAdapter } from './pbos-firestore-store.ts';
import { assertFinanceScope, sameScope, type FinanceContext } from './pbos-finance-scope.ts';
import { createBalancedJournalEntry } from '../domain/pos/engines/accountingEngine.ts';
import type { FixedAsset, InvestmentRecord } from '../domain/pos/types/domain.ts';
import { quoteAssetDepreciation, monthIndex, type ApprovedAssetSchedule } from '../domain/pos/utils/assetDepreciation.ts';
import { istBusinessDateKey } from '../domain/pos/utils/formatters.ts';
import type { CapitalTermsRevision } from './pbos-capital-terms-service.ts';

type Scoped = { orgId:number; outletId:string; journalId:string; bankAccountId:string; fingerprint:string };
export type CapitalRecord = Omit<InvestmentRecord,'ownershipPercent'|'interestRatePercent'> & Scoped & { businessDate:string; ownershipPercent:number|null; interestRatePercent:number|null; lastActionDate?:string; termsRevision?:number; agreementReference?:string };
export type AssetRecord = FixedAsset & Scoped & { createdAt:string; createdBy:string; qrPayload:string; retiredAt?:string; lastActionDate?:string; depreciationPeriods?:string[]; depreciationSchedule?:ApprovedAssetSchedule };
export interface CapitalPostingInput {
  idempotencyKey:string; kind:'OWNER_CAPITAL'|'PARTNER_CAPITAL'|'BUSINESS_LOAN'|'RENTAL_DEPOSIT'|'ASSET_PURCHASE';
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
  if(!input||!['OWNER_CAPITAL','PARTNER_CAPITAL','BUSINESS_LOAN','RENTAL_DEPOSIT','ASSET_PURCHASE'].includes(input.kind)||typeof input.name!=='string'||!input.name.trim()||input.name.length>200||typeof input.idempotencyKey!=='string'||!/^[a-zA-Z0-9_.:-]{1,128}$/.test(input.idempotencyKey)||!Number.isSafeInteger(input.amountPaise)||input.amountPaise<=0||typeof input.bankAccountId!=='string'||!input.bankAccountId)fail('INVALID_CAPITAL_RECORD','Provide a name, bank account, stable operation key and positive integer paise.');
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
    const outgoing=asset||input.kind==='RENTAL_DEPOSIT';
    const otherCode=asset?'1500':input.kind==='RENTAL_DEPOSIT'?'1400':input.kind==='BUSINESS_LOAN'?'2300':'3000';
    const journal=createBalancedJournalEntry({id:journalId,branchId:c.outletId,referenceId:id,narration:`${input.kind}: ${normalized.name}`,postedBy:c.uid,lines:[
      {accountCode:outgoing?otherCode:'1030',accountName:asset?'Fixed assets':outgoing?'Refundable rental deposit':'Business bank account',debitPaise:input.amountPaise,creditPaise:0},
      {accountCode:outgoing?'1030':otherCode,accountName:outgoing?'Business bank account':input.kind==='BUSINESS_LOAN'?'Business loans payable':'Owner and partner capital',debitPaise:0,creditPaise:input.amountPaise}]});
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
    assets:(await tx.list<AssetRecord>(C.fixedAssets,{field:'outletId',value:c.outletId})).map(r=>r.data).filter(r=>sameScope(r,c)).map(r=>({...r,nextDepreciation:quoteAssetDepreciation(r)})),
    actions:(await tx.list<CapitalAction>(C.capitalActions,{field:'outletId',value:c.outletId})).map(r=>r.data).filter(r=>sameScope(r,c)).sort((a,b)=>a.businessDate.localeCompare(b.businessDate)||a.id.localeCompare(b.id)),
    terms:(await tx.list<CapitalTermsRevision>(C.capitalTerms,{field:'outletId',value:c.outletId})).map(r=>r.data).filter(r=>sameScope(r,c)).sort((a,b)=>a.recordId.localeCompare(b.recordId)||a.revision-b.revision),
    banks:(await tx.list<any>(C.bankAccounts,{field:'outletId',value:c.outletId})).map(r=>r.data).filter(r=>sameScope(r,c)).map(r=>({id:r.id,bankName:r.bankName,accountMasked:r.accountMasked}))}));
}
export type CapitalRegister=Awaited<ReturnType<typeof getCapitalRegister>>;

export interface CapitalActionInput {
  idempotencyKey:string; recordId:string; kind:'CAPITAL_DRAWING'|'LOAN_REPAYMENT'|'LOAN_INTEREST_PAYMENT'|'DEPOSIT_REFUND'|'DEPRECIATION'|'ASSET_RETIREMENT';
  businessDate:string; reason:string; amountPaise:number; bankAccountId?:string; period?:string; paymentReference?:string;
}
export interface CapitalAction extends Omit<CapitalActionInput,'bankAccountId'|'period'> {
  bankAccountId:string|null; period:string|null;
  id:string; orgId:number; outletId:string; journalId:string; fingerprint:string; approvedBy:string; createdAt:string;
}
/** Explicit authorized postings. Retirement is a zero-proceeds write-off, never a disguised taxable sale. */
export async function postCapitalAction(a:PbosPersistenceAdapter,c:FinanceContext,input:CapitalActionInput) {
  assertFinanceScope(c,['owner','accountant']);
  if(!input||!['CAPITAL_DRAWING','LOAN_REPAYMENT','LOAN_INTEREST_PAYMENT','DEPOSIT_REFUND','DEPRECIATION','ASSET_RETIREMENT'].includes(input.kind)||typeof input.idempotencyKey!=='string'||!/^[a-zA-Z0-9_.:-]{1,128}$/.test(input.idempotencyKey)||typeof input.recordId!=='string'||!/^[a-f0-9]{64}$/.test(input.recordId)||typeof input.reason!=='string'||!input.reason.trim()||input.reason.length>1000||!Number.isSafeInteger(input.amountPaise)||input.amountPaise<0)fail('INVALID_CAPITAL_ACTION','Provide a record, reason, operation key and integer paise.');
  const businessDate=date(input.businessDate);const asset=['DEPRECIATION','ASSET_RETIREMENT'].includes(input.kind);
  if(input.kind!=='ASSET_RETIREMENT'&&input.amountPaise===0)fail('INVALID_CAPITAL_ACTION','A positive amount is required.');
  if(input.kind==='ASSET_RETIREMENT'&&input.amountPaise!==0)fail('INVALID_CAPITAL_ACTION','Retirement is a zero-proceeds write-off. Asset sales require a taxable disposal workflow.');
  if(input.kind==='DEPRECIATION'&&(typeof input.period!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.period)||input.period!==businessDate.slice(0,7)))fail('INVALID_DEPRECIATION_PERIOD','Select the posting month matching the business date.');
  if(!asset&&(typeof input.bankAccountId!=='string'||!input.bankAccountId))fail('BANK_ACCOUNT_REQUIRED','Choose the bank account used for payment.');
  const interest=input.kind==='LOAN_INTEREST_PAYMENT';
  if(interest&&(typeof input.paymentReference!=='string'||!input.paymentReference.trim()||input.paymentReference.length>120))fail('INTEREST_REFERENCE_REQUIRED','An actual payment or voucher reference is required for interest.');
  const normalized={recordId:input.recordId,kind:input.kind,businessDate,reason:input.reason.trim(),amountPaise:input.amountPaise,bankAccountId:asset?null:input.bankAccountId!,period:input.kind==='DEPRECIATION'?input.period!:null};
  const id=crypto.createHash('sha256').update(JSON.stringify([c.orgId,c.outletId,'action',input.idempotencyKey])).digest('hex');
  // Keep old fingerprints byte-compatible for already posted actions and offline retries.
  const paymentReference=interest?input.paymentReference!.trim().toUpperCase():undefined;
  const payload=interest?{...normalized,paymentReference}:normalized;
  const fingerprint=crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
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
    const revision=record.actionRevision??0;
    if(!Number.isSafeInteger(revision)||revision<0||revision===Number.MAX_SAFE_INTEGER)fail('CAPITAL_RECONCILIATION_REQUIRED','Action revision requires reconciliation.',409);
    let updated:any={...record,lastActionDate:businessDate,actionRevision:revision+1};
    const interestMarker=interest?`loan_interest_${crypto.createHash('sha256').update(JSON.stringify([c.orgId,c.outletId,input.recordId,paymentReference])).digest('hex')}`:null;
    if(interestMarker&&await tx.get(C.idempotency,interestMarker))fail('INTEREST_REFERENCE_CONFLICT','Interest with this payment reference is already posted for the loan.',409);
    if(!asset){
      const matches=(input.kind==='LOAN_REPAYMENT'||interest)?record.type==='BUSINESS_LOAN':input.kind==='DEPOSIT_REFUND'?record.type==='RENTAL_DEPOSIT':['OWNER_CAPITAL','PARTNER_CAPITAL'].includes(record.type);
      if(!matches)fail('CAPITAL_ACTION_MISMATCH','Action does not match the recorded funding type.',409);
      if(!Number.isSafeInteger(record.principalPaise)||!Number.isSafeInteger(record.recoveredPaise)||record.principalPaise<=0||record.recoveredPaise<0||record.recoveredPaise>record.principalPaise)fail('CAPITAL_RECONCILIATION_REQUIRED','Principal or recovery balance requires reconciliation.',409);
      if(!interest&&input.amountPaise>record.principalPaise-record.recoveredPaise)fail('RECOVERY_EXCEEDS_PRINCIPAL','Payment exceeds unrecovered principal.',409);
      if(!interest)updated.recoveredPaise=record.recoveredPaise+input.amountPaise;
      if(input.kind==='DEPOSIT_REFUND'){
        add('1030','Business bank account',input.amountPaise,0);add('1400','Refundable rental deposits',0,input.amountPaise);
      }else{
        add(interest?'6750':input.kind==='LOAN_REPAYMENT'?'2300':'3000',interest?'Loan interest expense':input.kind==='LOAN_REPAYMENT'?'Business loans payable':'Owner and partner capital',input.amountPaise,0);
        add('1030','Business bank account',0,input.amountPaise);
      }
    }else{
      if(record.retiredAt)fail('ASSET_RETIRED','This asset has already been retired.',409);
      if(!Number.isSafeInteger(record.purchaseCostPaise)||!Number.isSafeInteger(record.accumulatedDepreciationPaise)||record.purchaseCostPaise<=0||record.accumulatedDepreciationPaise<0||record.accumulatedDepreciationPaise>record.purchaseCostPaise)fail('ASSET_RECONCILIATION_REQUIRED','Asset book value requires reconciliation.',409);
      const book=record.purchaseCostPaise-record.accumulatedDepreciationPaise;
      if(input.kind==='DEPRECIATION'){
        if(record.depreciationSchedule){
          const quote=quoteAssetDepreciation(record);
          if(!quote||quote.period!==input.period||quote.amountPaise!==input.amountPaise)fail('SCHEDULE_CHARGE_MISMATCH','Charge must match the next approved schedule period and amount.',409);
          if(quote.period>istBusinessDateKey(new Date()).slice(0,7))fail('SCHEDULE_NOT_DUE','The scheduled charge period has not started.',409);
        }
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
    const row:CapitalAction={...payload,id,idempotencyKey:input.idempotencyKey,orgId:c.orgId,outletId:c.outletId,journalId,fingerprint,approvedBy:c.uid,createdAt};
    tx.set(collection,input.recordId,updated);
    if(interestMarker)tx.create(C.idempotency,interestMarker,{orgId:c.orgId,outletId:c.outletId,recordId:input.recordId,paymentReference,actionId:id});
    tx.create(C.capitalActions,id,row);
    tx.create(C.journalEntries,journalId,{...journal,date:businessDate,orgId:c.orgId,outletId:c.outletId});
    tx.create(C.internalEvents,journalId,{executionId:journalId,orgId:c.orgId,outletId:c.outletId,eventType:'capital_action_posted',workflow:'capital_to_accounting',idempotencyKey:input.idempotencyKey,status:'completed',attempts:1,summary:'Approved capital action and balanced journal committed.',relatedEntityId:input.recordId,executedAt:createdAt,actorUid:c.uid,journalId,createdAt});
    return row;
  });
}

export interface AssetScheduleInput { idempotencyKey:string; recordId:string; effectiveMonth:string; residualValuePaise:number; wdvRateBasisPoints?:number }
export async function approveAssetSchedule(a:PbosPersistenceAdapter,c:FinanceContext,input:AssetScheduleInput) {
  assertFinanceScope(c,['owner','accountant']);
  if(!input||typeof input.recordId!=='string'||!/^[a-f0-9]{64}$/.test(input.recordId)||typeof input.idempotencyKey!=='string'||!/^[a-zA-Z0-9_.:-]{1,128}$/.test(input.idempotencyKey)||typeof input.effectiveMonth!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.effectiveMonth)||!Number.isSafeInteger(input.residualValuePaise)||input.residualValuePaise<0)fail('INVALID_ASSET_SCHEDULE','Provide the asset, effective month, operation key and nonnegative residual paise.');
  return a.runTransaction(async tx=>{
    const asset=await tx.get<AssetRecord>(C.fixedAssets,input.recordId);
    if(!sameScope(asset,c)||asset!.id!==input.recordId)fail('CAPITAL_RECORD_NOT_FOUND','Asset is not registered at this outlet.',404);
    const row=asset!;
    const id=crypto.createHash('sha256').update(JSON.stringify([c.orgId,c.outletId,'schedule',input.idempotencyKey])).digest('hex');
    const rate=row.depreciationMethod==='WDV'?input.wdvRateBasisPoints??null:null;
    const existing=row.depreciationSchedule;
    if(existing){if(existing.id===id&&existing.effectiveMonth===input.effectiveMonth&&existing.residualValuePaise===input.residualValuePaise&&existing.wdvRateBasisPoints===rate)return existing;fail('ASSET_SCHEDULE_CONFLICT','This asset already has an approved schedule; amendments require a reviewed supersession workflow.',409);}
    const acquisition=monthIndex(row.purchaseDate.slice(0,7));const start=monthIndex(input.effectiveMonth);
    if(row.retiredAt||start<acquisition||start>=acquisition+row.usefulLifeYears*12||(row.depreciationPeriods||[]).some(p=>monthIndex(p)>=start)||!Number.isSafeInteger(row.purchaseCostPaise)||!Number.isSafeInteger(row.accumulatedDepreciationPaise)||input.residualValuePaise>row.purchaseCostPaise-row.accumulatedDepreciationPaise||row.accumulatedDepreciationPaise<0)fail('INVALID_ASSET_SCHEDULE','Schedule must follow recorded depreciation, fall within useful life and preserve a valid residual value.');
    if(row.depreciationMethod==='WDV'&&(!Number.isInteger(rate)||rate!<1||rate!>10000))fail('INVALID_ASSET_SCHEDULE','Approve an explicit WDV annual rate between 1 and 10000 basis points.');
    const schedule:ApprovedAssetSchedule={id,effectiveMonth:input.effectiveMonth,residualValuePaise:input.residualValuePaise,wdvRateBasisPoints:rate,method:row.depreciationMethod,usefulLifeYears:row.usefulLifeYears,approvedBy:c.uid,approvedAt:new Date().toISOString(),rule:'ORIGINAL_ANNUAL_THEN_MONTHLY_HALF_UP_V1'};
    quoteAssetDepreciation({...row,depreciationSchedule:schedule});
    const marker=`asset_schedule_${id}`;const used=await tx.get<any>(C.idempotency,marker);
    if(used)fail('ASSET_SCHEDULE_CONFLICT','Schedule operation key was already used for another asset.',409);
    tx.set(C.fixedAssets,row.id,{...row,depreciationSchedule:schedule});
    tx.create(C.idempotency,marker,{id,orgId:c.orgId,outletId:c.outletId,recordId:row.id,idempotencyKey:input.idempotencyKey});
    tx.create(C.internalEvents,marker,{executionId:marker,orgId:c.orgId,outletId:c.outletId,eventType:'asset_schedule_approved',workflow:'asset_depreciation_approval',idempotencyKey:input.idempotencyKey,status:'completed',attempts:1,summary:'Depreciation schedule approved; no financial charge posted.',relatedEntityId:row.id,executedAt:schedule.approvedAt,actorUid:c.uid,createdAt:schedule.approvedAt,schedule});
    return schedule;
  });
}
