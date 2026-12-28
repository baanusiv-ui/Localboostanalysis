import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {approvedRouter,projectApproved} from '../src/services/approved-router.mjs';
import {draftAdvice,nextSlot,lifecycle,workflows} from '../src/services/approved-workflows.mjs';
import {recipes,finance,targets,forecast,contribution,acquisition,cohorts} from '../src/services/approved-metrics.mjs';
import {footfall,assets,licences,inbox,outlet,reputation,calendar,instagram} from '../src/services/approved-operations.mjs';
const scope={organizationId:'paanagam',outletId:'branch_valayapatty'};
const observedAt='2025-02-01T00:00:00.000Z',now=Date.parse(observedAt),asOf='2025-02-01';
const period={start:'2025-01-01',end:'2025-01-31'};
test('signed expense reversals, incomplete costing, safe net and undefined denominators',()=>{
 const d={...period,currency:'INR',closed:true,refundsApplied:true,netRevenuePaise:10000,cogsPaise:4000,fifoComplete:true,expensesComplete:true,
  expenses:[{id:'charge',signedPaise:1500},{id:'reversal',signedPaise:-500}]};
 assert.equal(finance(d,asOf).at(-1),'Net profit ₹50.00');
 assert.equal(finance({...d,fifoComplete:false,cogsPaise:null},asOf).at(-1),'Net profit unavailable');
 assert.throws(()=>finance({...d,closed:false},asOf));
 assert.match(targets({rows:[{id:'a',metric:'transactions',baseline:10,actual:15,target:20,approvalRef:'r',...period,coveredThrough:period.end}]},asOf)[0],/50.0%/);
 assert.match(contribution({...period,refundsAttributed:true,costCoverage:'complete',items:[{id:'tea',netRevenuePaise:200,cogsPaise:60,otherVariablePaise:40}]},asOf)[0],/₹1.00/);
 const campaign={...period,campaign:'test',model:'last_non_direct_click',deduplicated:true,posMatched:true,spendPaise:100,sessions:4,convertingSessions:1,newCustomers:0,netRevenuePaise:0};
 assert.match(acquisition(campaign,asOf)[2],/Undefined/);
 assert.throws(()=>acquisition({...campaign,posMatched:false},asOf));
});
test('weekday forecast requires contiguous closed dates, holdout cannot train on itself',()=>{
 const days=Array.from({length:35},(_,i)=>({date:new Date(now-(35-i)*86400000).toISOString().slice(0,10),closed:true,netRevenuePaise:i<28?100:200}));
 const report=forecast({days,authoritative:true},asOf);
 assert.match(report[1],/₹8.75/);assert.match(report[2],/₹1.00/);
 assert.throws(()=>forecast({days:days.slice(1),authoritative:true},asOf));
 assert.throws(()=>forecast({days,authoritative:false},asOf));
});
test('ingredient conversion, intermediate yield and ×3 preserve paise. Reject cycles and unit mismatch',()=>{
 const ingredient={id:'milk',kind:'ingredient',quantity:1,unit:'l',pricePaise:6000,priceDate:asOf};
 const batch={id:'base',kind:'batch',quantity:400,unit:'ml',approved:true,version:'v1',inputs:[{id:'milk',quantity:500,unit:'ml'}]};
 const cup={...batch,id:'cup',kind:'recipe',quantity:2,unit:'each',inputs:[{id:'base',quantity:200,unit:'ml'}]};
 assert.match(recipes({nodes:[ingredient,batch,cup]},asOf)[2],/serving ₹7.50 · ×3 suggestion ₹22.50/);
 for(const id of ['base','missing'])assert.throws(()=>recipes({nodes:[{...batch,inputs:[{id,quantity:1,unit:'ml'}]}]},asOf));
 assert.throws(()=>recipes({nodes:[{...ingredient,unit:'kg'},batch]},asOf));
});
test('cohort denominators, reviewed themes, independent inbox and calendar receipts',()=>{
 const config={...period,uniqueCustomers:true,firstTime:3,returning:1,frequent:1,frequentThreshold:3,optedIn:1};
 assert.match(cohorts(config,asOf)[1],/25.0%/);
 assert.throws(()=>cohorts({...config,frequent:4},asOf));
 assert.match(reputation({rows:[{id:'a',created:asOf,rating:4,sentiment:'uncertain',theme:'food',reply:'draft',evidenceRef:'r'}]},asOf)[1],/uncertain/);
 assert.throws(()=>inbox({rows:[{id:'a',delivery:'delivered',consent:'unknown',assigned:'owner',unread:1}]}));
 assert.match(instagram({...period,accountRef:'a',readApproved:true,reach:1,impressions:3,interactions:0},asOf)[1],/impressions 3/);
 const entry={id:'post1',scheduledDay:asOf,state:'draft',dedupeKey:'key'};
 assert.throws(()=>calendar({rows:[entry,{...entry,id:'post2'}]}));
});
test('occupancy reconciles all IST hours. Invalid and stale projections cannot expose totals',()=>{
 const record={...scope,kind:'footfall',source:'smartconnect',schemaVersion:1,approvalRef:'a',observedAt,deviceRef:'device',status:'connected',
  privateLinkVerified:true,day:asOf,entriesToday:12,exitsToday:6,openingOccupancy:1,estimatedLiveOccupancy:7,
  hourlyFootfall:Array.from({length:6},(_,i)=>({hour:'0'+i,entries:2,exits:1}))};
 const fresh=projectApproved('footfall',record,scope,now);
 assert.deepEqual(fresh.hourly,record.hourlyFootfall);
 assert.ok(!Object.hasOwn(fresh,'deviceRef'));
 assert.ok(!Object.hasOwn(projectApproved('footfall',record,scope,now+300001),'hourly'));
 assert.match(footfall(record,asOf)[0],/occupancy 7/);
 assert.deepEqual(projectApproved('footfall',record,scope,now+300001).lines,[]);
 for(const patch of [{outletId:'other'},{organizationId:'other'},{estimatedLiveOccupancy:5},{privateLinkVerified:false},{hourlyFootfall:[]}]){
  assert.throws(()=>projectApproved('footfall',{...record,...patch},scope,now));
 }
});
test('outlet, calendar deadlines and document references',()=>{
 const hours=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(id=>({id,open:'08:00',close:'17:00'}));
 assert.equal(outlet({zone:'Asia/Kolkata',currency:'INR',profileVersion:'v1',hours}).length,8);
 assert.match(assets({rows:[{id:'a',type:'meter',model:'m',zone:'front',purchased:period.start,lastService:period.start,warrantyEnd:asOf,intervalDays:10,status:'active',evidenceRef:'a'}]},asOf)[0],/overdue/);
 assert.match(licences({rows:[{id:'x',documentRef:'doc',verified:true,issue:period.start,expiry:period.end,inspection:'pass'}]},asOf)[0],/Expired/);
});
test('disabled IST schedule preview, missed slot, bounded retries, no error data',()=>{
 assert.equal(nextSlot('monthly',0,Date.parse('2025-01-31T18:29:59Z')),'2025-01-31T18:30:00.000Z');
 const schedule={id:'brand',approvalRef:'x',approvedAt:'2024-12-01T00:00:00Z',zone:'Asia/Kolkata',channel:'internal',enabled:false,hour:0};
 const run={id:'r',workflow:'brand',started:'2025-01-01T00:00:00Z',ended:'2025-01-01T00:01:00Z',retry:1,state:'failed',transient:true,error:'sensitive'};
 const report=workflows({observedAt,runs:[run],schedules:[schedule]});
 const preview=projectApproved("workflows",{...scope,source:"pbos",kind:"workflows",schemaVersion:1,approvalRef:"a",observedAt,runs:[run],schedules:[schedule]},scope,now);
 assert.deepEqual(preview.failures,[0]);assert.equal(preview.scheduleCount,1);assert.equal(preview.runCount,1);
 assert.match(report[0],/Elapsed slot/);assert.match(report[1],/00:03:00/);assert.doesNotMatch(report[1],/sensitive/);
 assert.throws(()=>workflows({observedAt,runs:[{...run,retry:4}],schedules:[schedule]}));
});
test('audited lifecycle and approved zero-cost model boundary',async()=>{
 const row={id:'alert',evidenceRef:'ref',escalateOn:asOf,history:[{at:observedAt,state:'open',actorRef:'a',reasonCode:'review'}]};
 assert.match(lifecycle('alert',{rows:[row],observedAt})[0],/Escalation due/);
 assert.throws(()=>lifecycle('advice',{rows:[row],observedAt}));
 const adapter={approved:true,maxSpendPaise:0,generate:async()=>({action:'review_sales',priority:'P1',confidence:'low',reasonCode:'trend',limitationCode:'coverage',evidenceIds:['a'],raw:'secret'})};
 assert.doesNotMatch(JSON.stringify(await draftAdvice(adapter,['a'])),/secret/);
 await assert.rejects(draftAdvice(adapter,['b']));
 await assert.rejects(draftAdvice({...adapter,maxSpendPaise:1},['a']));
 await assert.rejects(draftAdvice({...adapter,generate:()=>new Promise(()=>{})},['a'],5));
});
test('exact access check precedes fixed SQL, unknown snapshots, filters and writes rejected',async()=>{
 const owner={ok:true,...scope,role:'OWNER',aal:'aal2'};
 let access=owner,reads=0;
 const app=express();
 app.use(approvedRouter({scope,authorize:async()=>access,query:async(sql:string,args:string[])=>{
  assert.match(sql,/organization_id=\$1 and outlet_id=\$2/);
  assert.deepEqual(args,[...Object.values(scope),'pbosAnalytics','approved:v1:finance']);reads++;
  return {rows:[]};
 }}));
 const server=app.listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 try{
  const address=server.address();assert.ok(address&&typeof address==='object');
  const url='http://127.0.0.1:'+address.port+'/';
  for(const patch of [{organizationId:'other'},{outletId:'other'},{role:'VIEWER'},{aal:'aal1'}]){
   access={...owner,...patch};assert.equal((await fetch(url+'finance')).status,403);
  }
  access=owner;
  for(const path of ['constructor','finance?outlet=other'])assert.equal((await fetch(url+path)).status,400);
  assert.equal((await fetch(url+'finance',{method:'POST'})).status,405);assert.equal(reads,0);
  const response=await fetch(url+'finance');assert.equal(response.headers.get('cache-control'),'no-store');
  assert.deepEqual(await response.json(),{kind:'finance',state:'missing'});assert.equal(reads,1);
 }finally{server.close();}
});

import {recipePreview} from '../src/lib/recipePreview.ts';
test('recipe extraction flags duplicate inputs, yield conflicts, missing allergens and unsafe fields',()=>{
 const header='recipeId\tversion\tyield\tingredientId\tquantity\tunit\tallergens';
 const row='coffee\tv1\t2\tmilk\t100\tml\tdairy';
 const result=recipePreview([header,row,row,'coffee\tv1\t3\tsugar\t5\tg\t'].join('\n'));
 assert.equal(result[0].issues.length,0);
 assert.ok(result[1].issues.includes('Duplicate ingredient'));
 assert.ok(result[2].issues.includes('Conflicting version or yield'));
 assert.ok(result[2].issues.includes('Review allergens'));
 assert.throws(()=>recipePreview(row));
});

test('approved evidence event preview requires exact scope and does not redispatch a recorded event',()=>{
 const schedule={id:'brand',approvalRef:'x',approvedAt:'2024-12-01T00:00:00Z',zone:'Asia/Kolkata',channel:'internal',enabled:false,hour:0};
 const event={...scope,id:'e',type:'snapshot_reviewed',evidenceRef:'r',workflow:'brand',at:observedAt};
 const data={...scope,observedAt,schedules:[schedule],runs:[],events:[event]};
 assert.match(workflows(data).at(-1)!,/Manual review pending/);
 assert.throws(()=>workflows({...data,events:[{...event,outletId:'other'}]}));
 assert.throws(()=>workflows({...data,events:[event,event]}));
 const run={id:'run1',workflow:'brand',eventId:'e',started:observedAt,state:'started',retry:0};
 assert.match(workflows({...data,runs:[run]}).at(-1)!,/already recorded/);
});

test('report status validates the registry in one scoped read and exposes only state and observation time',async()=>{
 const owner={ok:true,...scope,role:'OWNER',aal:'aal2'};
 let access={...owner,aal:'aal1'},reads=0;
 const app=express();
 const stamp=new Date().toISOString();
 app.use(approvedRouter({scope,authorize:async()=>access,query:async(sql:string,args:unknown[])=>{
  reads++;
  assert.match(sql,/^select /);
  assert.deepEqual(args.slice(0,2),Object.values(scope));
  assert.equal((args[3] as string[]).length,19);
  const body={...scope,schemaVersion:1,approvalRef:'private',observedAt:stamp,rows:[],source:'owner',kind:'calendar'};
  return {rows:[
   {collection:'pbosContentCalendar',documentId:'approved:v1:calendar',body},
   {collection:'pbosGrowthAudits',documentId:'approved:v1:targets',body:{...body,kind:'targets',observedAt}},
   {collection:'pbosAnalytics',documentId:'approved:v1:finance',body:{...body,outletId:'foreign'}}
  ]};
 }}));
 const server=app.listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 try{
  const address=server.address();assert.ok(address&&typeof address==='object');
  const url='http://127.0.0.1:'+address.port+'/status';
  assert.equal((await fetch(url)).status,403);
  access=owner;
  assert.equal((await fetch(url+'?scope=other')).status,400);
  assert.equal(reads,0);
  const response=await fetch(url);
  assert.equal(response.headers.get('cache-control'),'no-store');
  const {reports}=await response.json();
  assert.equal(reads,1);assert.equal(reports.length,19);
  assert.deepEqual(reports.filter((r:{state:string})=>r.state!=='missing'),[
   {kind:'finance',state:'invalid'},{kind:'targets',state:'stale',observedAt},
   {kind:'calendar',state:'empty',observedAt:stamp}
  ]);
 }finally{server.close();}
});
