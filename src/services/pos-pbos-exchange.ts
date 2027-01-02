import {ownerAssurance} from '../security/owner-session.mjs';
// Read-only candidate consumer. Never treats missing or synthetic data as live sales.
import {parsePosRehearsalSnapshot} from './pos-rehearsal-contract';
import {validateCandidateEconomics} from '../lib/candidateEconomics';
import {validateCandidateFinancials} from '../lib/candidateFinancials';
import {validateCandidateHours} from './pos-candidate-hours';
type Query=(sql:string,args:unknown[])=>Promise<{rows:Record<string,unknown>[]}>;
type VerifiedScope={ok:boolean;organizationId:string;outletId:string;role:string;aal:string};
const blockers=['PRODUCTION_SOURCE_COMPLETENESS_UNVERIFIED','FULL_VALUE_RECONCILIATION_UNVERIFIED','FIFO_FEFO_ORDER_UNVERIFIED','LIVE_EXPORT_ACCEPTANCE_PENDING'];
const amount=(v:unknown)=>{
 const n=typeof v==='number'?v:typeof v==='string'&&/^-?(0|[1-9]\d*)$/.test(v)?Number(v):NaN;
 if(!Number.isSafeInteger(n))throw Error('Invalid database amount');
 return n;
};
const validDay=(day:string)=>/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day+'T00:00:00Z').toISOString().slice(0,10)===day;
const snapshotFields='organization_id,outlet_id,business_day::text as business_day,revision,contract,authoritative,production_export_allowed,currency,timezone,bills,refund_events,subtotal_paise,discount_paise,gross_collected_paise,refund_paise,net_collections_paise,net_tax_paise,net_revenue_paise,product_demand,raw_inventory,daily_movements,hourly_sales,published_at,to_jsonb(s)->\'economics\' as economics,to_jsonb(s)->\'financials\' as financials';
function requireScope(scope:VerifiedScope){
 if(process.env.PAANAGAM_SUPABASE_CANDIDATE!=='1'||process.env.POS_PBOS_EXCHANGE_REHEARSAL!=='1')throw Error('Explicit isolated exchange mode required');
 if(scope?.ok!==true||scope.organizationId!=='paanagam'||scope.outletId!=='branch_valayapatty'||!['OWNER','MANAGER'].includes(scope.role)||!ownerAssurance(scope))throw Error('Verified PBOS session required');
}
export async function readPosCandidateSnapshot(query:Query,scope:VerifiedScope,day:string){
 requireScope(scope);
 if(!validDay(day))throw Error('Invalid IST day');
 const r=await query('select '+snapshotFields+' from pos_pbos_exchange.candidate_snapshots s where organization_id=$1 and outlet_id=$2 and business_day=$3::date order by revision desc limit 1',[scope.organizationId,scope.outletId,day]);
 if(r.rows.length===0)return {state:'missing' as const,authoritative:false as const,snapshot:null};
 if(r.rows.length!==1)throw Error('Unexpected exchange row count');
 return parseRow(r.rows[0],scope,day);
}
function parseRow(row:Record<string,unknown>,scope:VerifiedScope,day:string){
 if(row.organization_id!==scope.organizationId||row.outlet_id!==scope.outletId||row.business_day!==day||row.contract!=='pos-candidate-snapshot-v1'||row.authoritative!==false||row.production_export_allowed!==false||row.currency!=='INR'||row.timezone!=='Asia/Kolkata')throw Error('Unexpected exchange scope or authority');
 const revision=amount(row.revision);if(revision<1||revision>2147483647)throw Error('Invalid source revision');
 const totals={bills:amount(row.bills),refundEvents:amount(row.refund_events),subtotalPaise:amount(row.subtotal_paise),discountPaise:amount(row.discount_paise),grossCollectedPaise:amount(row.gross_collected_paise),refundPaise:amount(row.refund_paise),netCollectionsPaise:amount(row.net_collections_paise),netTaxPaise:amount(row.net_tax_paise),netRevenuePaise:amount(row.net_revenue_paise)};
 const snapshot=parsePosRehearsalSnapshot({status:'candidate_snapshot_reconciled',authoritative:false,productionExportAllowed:false,outletId:'valayapatty-namakkal',day,currency:'INR',monetaryUnit:'integer_paise',timezone:'Asia/Kolkata',sales:{totals,productDemand:row.product_demand,productDemandBasis:'gross_posted_units_before_refunds'},inventory:{coverage:'raw_ingredient_stock_only',snapshotKind:'current_balances_with_eligibility_day',historicalBalanceVerified:false,rows:row.raw_inventory,dailyMovements:row.daily_movements},blockers},day);
 const published=row.published_at;
 const timestamp=published instanceof Date?published.getTime():typeof published==='string'?Date.parse(published):NaN;
 const publishedAt=Number.isFinite(timestamp)?new Date(timestamp).toISOString():null;
 return {state:'candidate' as const,publishedAt,revision,authoritative:false as const,snapshot:{...snapshot,economics:validateCandidateEconomics(row.economics,snapshot.productDemand,totals.grossCollectedPaise),financials:validateCandidateFinancials(row.financials),hourlySales:validateCandidateHours(row.hourly_sales,totals),forecastReadiness:{ready:false as const,reason:'AUTHORITATIVE_CLOSED_DAY_HISTORY_REQUIRED',productionRecommendationAllowed:false as const}}};
}

export const MAX_CANDIDATE_RANGE_DAYS=62;
export function candidateRangeDays(start:string,end:string):string[]{
 if(!validDay(start)||!validDay(end))throw Error('Invalid IST range');
 const count=(Date.parse(end)-Date.parse(start))/86400000+1;
 if(count<1||count>MAX_CANDIDATE_RANGE_DAYS)throw Error('Invalid IST range length');
 return Array.from({length:count},(_,i)=>new Date(Date.parse(start)+i*86400000).toISOString().slice(0,10));
}
/** Read only latest revision per day; never expose inventory or manufacture zero rows. */
export async function readPosCandidateRange(query:Query,scope:VerifiedScope,start:string,end:string){
 requireScope(scope);
 if(scope.role!=='OWNER')throw Error('Verified PBOS owner sign-in required');
 const days=candidateRangeDays(start,end);
 const r=await query('select distinct on (s.business_day) '+snapshotFields+' from pos_pbos_exchange.candidate_snapshots s where organization_id=$1 and outlet_id=$2 and business_day between $3::date and $4::date order by s.business_day,revision desc limit 62',[scope.organizationId,scope.outletId,start,end]);
 const byDay=new Map<string,Record<string,unknown>>();
 for(const row of r.rows){
  if(typeof row.business_day!=='string'||!days.includes(row.business_day)||byDay.has(row.business_day)||row.organization_id!==scope.organizationId||row.outlet_id!==scope.outletId)throw Error('Unexpected range scope or duplicate');
  byDay.set(row.business_day,row);
 }
 const replies=days.map(day=>{
  const row=byDay.get(day);
  if(!row)return {ok:true,day,state:'missing',authoritative:false,snapshot:null};
  try{
   const parsed=parseRow(row,scope,day);
   const {totals,productDemand,economics,financials,hourlySales}=parsed.snapshot;
   const reply={ok:true,day,state:'candidate',authoritative:false,revision:parsed.revision,publishedAt:parsed.publishedAt,snapshot:{totals,productDemand,economics,financials,hourlySales}};
   // Bound the browser projection, and distinguish oversized/invalid data from absence.
   if(Buffer.byteLength(JSON.stringify(reply))>256_000)throw Error('Range day projection exceeds limit');
   return reply;
  }catch{return {ok:false,day,state:'unavailable',authoritative:false,snapshot:null};}
 });
 return {ok:true,authoritative:false,start,end,replies};
}
