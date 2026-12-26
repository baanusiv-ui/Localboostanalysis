import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readPosCandidateSnapshot} from '../src/services/pos-pbos-exchange.ts';
import {posRehearsalFixture as fixture} from './fixtures/pos-rehearsal-snapshot.ts';
const scope={ok:true,organizationId:'paanagam',outletId:'branch_valayapatty',role:'OWNER',aal:'aal2'};
const t=fixture.sales.totals;
const row={organization_id:'paanagam',outlet_id:'branch_valayapatty',business_day:fixture.day,revision:1,contract:'pos-candidate-snapshot-v1',authoritative:false,production_export_allowed:false,currency:'INR',timezone:'Asia/Kolkata',bills:t.bills,refund_events:t.refundEvents,subtotal_paise:String(t.subtotalPaise),discount_paise:String(t.discountPaise),gross_collected_paise:String(t.grossCollectedPaise),refund_paise:String(t.refundPaise),net_collections_paise:String(t.netCollectionsPaise),net_tax_paise:String(t.netTaxPaise),net_revenue_paise:String(t.netRevenuePaise),product_demand:fixture.sales.productDemand,raw_inventory:fixture.inventory.rows,daily_movements:fixture.inventory.dailyMovements,hourly_sales:[{hour:5,bills:1,refundEvents:0,grossCollectedPaise:1890,refundPaise:0,netCollectionsPaise:1890}]};
test('PBOS consumes restricted POS snapshot without marking it as authoritative',async()=>{
 const oldA=process.env.PAANAGAM_SUPABASE_CANDIDATE,oldB=process.env.POS_PBOS_EXCHANGE_REHEARSAL;
 process.env.PAANAGAM_SUPABASE_CANDIDATE='1';process.env.POS_PBOS_EXCHANGE_REHEARSAL='1';
 try{
  const r=await readPosCandidateSnapshot(async(sql,args)=>{assert.match(sql,/^select/);assert.match(sql,/order by revision desc limit 1/);assert.deepEqual(args,['paanagam','branch_valayapatty',fixture.day]);return {rows:[{...row,published_at:new Date("2026-12-15T08:00:00Z")}]};},scope,fixture.day);
  assert.equal(r.state,'candidate');assert.equal(r.publishedAt,'2026-12-15T08:00:00.000Z');assert.equal(r.authoritative,false);assert.equal(r.snapshot?.totals.netRevenuePaise,1800);assert.deepEqual(r.snapshot?.productDemand,fixture.sales.productDemand);assert.deepEqual(r.snapshot?.hourlySales,row.hourly_sales);assert.equal(r.snapshot?.forecastReadiness.ready,false);
  const old=await readPosCandidateSnapshot(async()=>({rows:[{...row,hourly_sales:null}]}),scope,fixture.day);assert.equal(old.snapshot?.hourlySales,null);
  const missing=await readPosCandidateSnapshot(async()=>({rows:[]}),scope,fixture.day);assert.equal(missing.snapshot,null);assert.equal(missing.state,'missing');
  for(const bad of [{...row,hourly_sales:[{...row.hourly_sales[0],netCollectionsPaise:1}]},{...row,hourly_sales:[{...row.hourly_sales[0],phone:'synthetic'}]},{...row,authoritative:true},{...row,net_revenue_paise:'1'},{...row,outlet_id:'foreign'},{...row,product_demand:[{...fixture.sales.productDemand[0],phone:'synthetic'}]}])await assert.rejects(readPosCandidateSnapshot(async()=>({rows:[bad]}),scope,fixture.day));
  for(const bad of [{...scope,role:'VIEWER'},{...scope,aal:'aal1'},{...scope,outletId:'foreign'}])await assert.rejects(readPosCandidateSnapshot(async()=>{throw Error('Query should not be reached');},bad,fixture.day),/Verified PBOS/);
  process.env.POS_PBOS_EXCHANGE_REHEARSAL='0';await assert.rejects(readPosCandidateSnapshot(async()=>({rows:[row]}),scope,fixture.day),/isolated/);
 }finally{if(oldA===undefined)delete process.env.PAANAGAM_SUPABASE_CANDIDATE;else process.env.PAANAGAM_SUPABASE_CANDIDATE=oldA;if(oldB===undefined)delete process.env.POS_PBOS_EXCHANGE_REHEARSAL;else process.env.POS_PBOS_EXCHANGE_REHEARSAL=oldB;}
});

test('bounded range uses one scoped latest-revision read and distinguishes missing and invalid days',async()=>{
 const oldA=process.env.PAANAGAM_SUPABASE_CANDIDATE,oldB=process.env.POS_PBOS_EXCHANGE_REHEARSAL;
 process.env.PAANAGAM_SUPABASE_CANDIDATE='1';process.env.POS_PBOS_EXCHANGE_REHEARSAL='1';
 const {readPosCandidateRange,candidateRangeDays}=await import('../src/services/pos-pbos-exchange.ts');
 try{
  assert.equal(candidateRangeDays('2026-10-15','2026-12-15').length,62);
  for(const [start,end] of [['2026-10-14','2026-12-15'],['2026-12-16','2026-12-15'],['2026-02-30','2026-03-01']])assert.throws(()=>candidateRangeDays(start,end));
  let calls=0;
  const result=await readPosCandidateRange(async(sql,args)=>{
   calls++;assert.match(sql,/^select distinct on \(s.business_day\)/);assert.match(sql,/order by s.business_day,revision desc limit 62/);
   assert.deepEqual(args,['paanagam','branch_valayapatty','2026-12-14','2026-12-16']);
   return {rows:[{...row,business_day:'2026-12-15',revision:3,published_at:new Date()},{...row,business_day:'2026-12-16',net_revenue_paise:'invalid'}]};
  },scope,'2026-12-14','2026-12-16');
  assert.equal(calls,1);assert.deepEqual(result.replies.map(v=>v.state),['missing','candidate','unavailable']);
  assert.ok('revision' in result.replies[1]);assert.equal(result.replies[1].revision,3);
  assert.ok(result.replies[1].snapshot&&!('inventory' in result.replies[1].snapshot)&&!('dailyMovements' in result.replies[1].snapshot));
  for(const bad of [{...scope,role:'MANAGER'},{...scope,aal:'aal1'},{...scope,outletId:'foreign'}])await assert.rejects(readPosCandidateRange(async()=>{throw Error('query reached');},bad,'2026-12-14','2026-12-16'),/Verified PBOS/);
  for(const rows of [[{...row,outlet_id:'foreign'}],[row,row],[{...row,business_day:'2026-12-20'}]])await assert.rejects(readPosCandidateRange(async()=>({rows}),scope,'2026-12-14','2026-12-16'),/range scope/);
 }finally{if(oldA===undefined)delete process.env.PAANAGAM_SUPABASE_CANDIDATE;else process.env.PAANAGAM_SUPABASE_CANDIDATE=oldA;if(oldB===undefined)delete process.env.POS_PBOS_EXCHANGE_REHEARSAL;else process.env.POS_PBOS_EXCHANGE_REHEARSAL=oldB;}
});
