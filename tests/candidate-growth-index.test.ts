import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {growthWindows,summarizeGrowthIndex,dailyPeriod} from '../src/services/growth-index-evidence.mjs';
import {createCandidateGrowthIndexRouter,readGrowthIndex} from '../src/services/candidate-growth-index.mjs';
const now=Date.parse('2026-12-26T12:00:00Z'),scope={organizationId:'paanagam',outletId:'branch_valayapatty'};
const windows=growthWindows('2026-12-23',now);
test('adjacent windows, no missing reweighting, zero baseline and transparent capped momentum',()=>{
 assert.deepEqual(windows,{current:{startDate:'2026-12-17',endDate:'2026-12-23'},previous:{startDate:'2026-12-10',endDate:'2026-12-16'}});
 assert.throws(()=>growthWindows('2026-12-26',now));assert.throws(()=>growthWindows('2026-02-30',now));
 const evidence=Object.fromEntries(['search','local','social','website','reviews'].map(id=>[id,{state:'reported',current:12,previous:10}]));
 assert.equal(summarizeGrowthIndex(evidence).index,60);
 assert.equal(summarizeGrowthIndex({...evidence,reviews:{state:'blocked'}}).index,null);
 assert.equal(summarizeGrowthIndex({...evidence,search:{state:'reported',current:0,previous:0}}).pillars[0].state,'zero_baseline');
 assert.equal(summarizeGrowthIndex({...evidence,search:{state:'reported',current:1000,previous:1}}).pillars[0].component,100);
});
test('GBP exact seven days required, stale and duplicate dates do not become zero',()=>{
 const rows=Array.from({length:7},(_,i)=>({day:new Date(Date.parse(windows.current.startDate)+i*86400000).toISOString().slice(0,10),impressions:0,retrievedAt:'2026-12-24T00:00:00Z'}));
 assert.deepEqual(dailyPeriod(rows,windows.current,now),{state:'reported',value:0});
 assert.equal(dailyPeriod(rows.slice(1),windows.current,now).state,'missing');
 assert.equal(dailyPeriod([...rows.slice(1),rows[1]],windows.current,now).state,'missing');
 assert.equal(dailyPeriod(rows.map(r=>({...r,retrievedAt:'2026-12-01T00:00:00Z'})),windows.current,now).state,'stale');
});
test('exact scoped period rows calculated independently, review contract withheld, missing source not fabricated',async()=>{
 const calls:unknown[][]=[];
 const query=async(sql:string,args:unknown[])=>{
  calls.push(args);assert.match(sql,/^select /);assert.deepEqual(args.slice(0,2),[scope.organizationId,scope.outletId]);
  if(String(args[2]).startsWith('gbp-reviews:'))return {rows:[]};
  if(sql.includes('google_business_profile')){assert.match(sql,/document_id = any\(\$4::text\[\]\)/);assert.equal((args[3] as string[]).length,14);return {rows:[]};}
  const id=String(args[3]),match=/(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/.exec(id);
  assert.ok(match);const [_,startDate,endDate]=match;
  if(args[4]==='facebook_organic')return {rows:[]};
  return {rows:[{documentId:id,startDate,endDate,retrievedAt:'2026-12-24T00:00:00Z',clicks:0,impressions:endDate===windows.current.endDate?12:10,position:5,sessions:4,pageViews:5}]};
 };
 const result=await readGrowthIndex(query,scope,windows,now);
 assert.equal(calls.length,9);assert.equal(result.index,null);assert.equal(result.eligible,2);assert.equal(result.pillars[0].deltaPct,20);assert.equal(result.pillars[1].state,'missing');assert.equal(result.pillars[4].state,'blocked');
});
test('growth endpoint requires owner MFA before reads, rejects arbitrary query and mutation',async()=>{
 let aal='aal1',reads=0;
 const app=express();app.use('/growth',createCandidateGrowthIndexRouter({scope,authorize:async()=>({ok:true,role:'OWNER',aal,...scope}),query:async()=>{reads++;return {rows:[]};}}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const addr=server.address();assert.ok(addr&&typeof addr!=='string');const url='http://127.0.0.1:'+addr.port+'/growth';
 try{assert.equal((await fetch(url)).status,403);aal='aal2';assert.equal((await fetch(url+'?account=other')).status,400);assert.equal((await fetch(url+'?end=bad')).status,400);assert.equal((await fetch(url,{method:'POST'})).status,405);assert.equal(reads,0);const r=await(await fetch(url)).json();assert.equal(r.index,null);assert.equal(r.eligible,0);assert.equal(reads,9);}finally{server.close();}
});

test('historical index reads selected GBP days even when more than 30 newer days exist',async()=>{
 const historical=growthWindows('2026-11-15',now);
 const days=Array.from({length:70},(_,i)=>new Date(Date.parse('2026-10-17')+i*86400000).toISOString().slice(0,10));
 const allRows=days.map(day=>({documentId:'gbp:10795263805288867929:'+day,day,retrievedAt:'2026-12-25T00:00:00Z',impressions:day>=historical.current.startDate?2:1,callClicks:0,directionRequests:0,websiteClicks:0}));
 const query=async(sql:string,args:unknown[])=>{
  if(!sql.includes('google_business_profile'))return {rows:[]};
  assert.match(sql,/document_id = any\(\$4::text\[\]\)/);
  assert.deepEqual(args.slice(0,3),['paanagam','branch_valayapatty','locations/10795263805288867929']);
  const expected=days.filter(day=>day>=historical.previous.startDate&&day<=historical.current.endDate).map(day=>'gbp:10795263805288867929:'+day);
  assert.deepEqual(args[3],expected);
  return {rows:allRows.filter(row=>expected.includes(row.documentId))};
 };
 const result=await readGrowthIndex(query,scope,historical,now);
 assert.equal(result.pillars[1].state,'reported');assert.equal(result.pillars[1].current,14);assert.equal(result.pillars[1].previous,7);assert.equal(result.pillars[1].component,100);assert.equal(result.index,null);
});
