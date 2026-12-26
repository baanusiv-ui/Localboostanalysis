import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {citationProviders,summarizeCitations} from '../src/services/citation-evidence.mjs';
import {createCandidateCitationRouter,readCitations} from '../src/services/candidate-citation-router.mjs';
const now=Date.parse('2026-12-26T12:00:00Z'),scope={organizationId:'paanagam',outletId:'branch_valayapatty'};
const record=(i:number,overrides={})=>({...citationProviders[i],schemaVersion:1,provider:citationProviders[i].id,locationId:i===0?'locations/10795263805288867929':null,syncMode:'manual_import',observedAt:'2026-12-25T00:00:00Z',reference:i===0?'https://maps.google.com/maps?cid=15321916603633909935':i===1?'https://maps.apple.com/place?test=fixture':i===2?'https://www.bing.com/maps?test=fixture':'https://www.justdial.com/fixture',name:'Test Café',address:'Fixture Road',phone:'078717 97171',...overrides});
test('canonical comparison: no absence inference, conservative translation/address differences, Indian phone forms',()=>{
 const rows=summarizeCitations([record(0),record(1,{name:' TEST CAFÉ ',phone:'+91 78717 97171',address:'Fixture road'}) ,record(2,{name:'சோதனை',address:null,phone:null})],now);
 assert.deepEqual(rows[1].comparison,{name:'match',address:'match',phone:'match'});
 assert.deepEqual(rows[2].comparison,{name:'different_text',address:'unknown',phone:'unknown'});
 assert.equal(rows[3].state,'unknown');
 assert.equal(rows[0].comparison.name,'unknown');
 assert.equal(summarizeCitations([record(1)],now)[1].comparison.name,'unknown');
});
test('rejects wrong origin, wrong GBP location, invalid phones, future timestamps and duplicate/foreign records; stale not comparable',()=>{
 for(const patch of [{reference:'https://maps.apple.com.evil.test/place'},{reference:'https://user@maps.apple.com/place'},{phone:'123'},{observedAt:'2027-01-01T00:00:00Z'}])assert.equal(summarizeCitations([record(1,patch)],now)[1].state,'invalid');
 assert.equal(summarizeCitations([record(0,{locationId:'foreign'})],now)[0].state,'invalid');
 assert.equal(summarizeCitations([record(0),record(1,{observedAt:'2026-10-24T00:00:00Z'})],now)[1].comparison.name,'unknown');
 assert.throws(()=>summarizeCitations([record(0),record(0)],now));
 assert.throws(()=>summarizeCitations([{documentId:'foreign'}],now));
});
test('exact document projection, no raw properties leaked',async()=>{
 const rows=await readCitations(async(sql:string,args:unknown[])=>{
  assert.match(sql,/octet_length\(body::text\)<=8192/);assert.match(sql,/document_id=any\(\$3::text\[\]\)/);
  assert.deepEqual(args,[scope.organizationId,scope.outletId,citationProviders.map(p=>p.documentId)]);
  return {rows:[{documentId:record(0).documentId,body:{...record(0),privateField:'secret'}},{documentId:record(1).documentId,body:null}]};
 },scope,now);
 assert.equal(rows[0].state,'reported');assert.equal(rows[1].state,'invalid');assert.equal(Object.hasOwn(rows[0].record!,'privateField'),false);
});
test('endpoint authorizes exact owner AAL2 before bounded reads, rejects mutations and query',async()=>{
 let aal='aal1',outletId=scope.outletId,reads=0;
 const app=express();app.use('/citations',createCandidateCitationRouter({scope,authorize:async()=>({ok:true,role:'OWNER',aal,organizationId:scope.organizationId,outletId}),query:async()=>{reads++;return {rows:[]};}}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const addr=server.address();assert.ok(addr&&typeof addr!=='string');const url='http://127.0.0.1:'+addr.port+'/citations';
 try{assert.equal((await fetch(url)).status,403);aal='aal2';outletId='other';assert.equal((await fetch(url)).status,403);outletId=scope.outletId;assert.equal((await fetch(url+'?provider=other')).status,400);assert.equal((await fetch(url,{method:'POST'})).status,405);assert.equal(reads,0);const r=await(await fetch(url)).json();assert.equal(r.rows.length,4);assert.ok(r.rows.every((row:{state:string})=>row.state==='unknown'));assert.equal(reads,1);}finally{server.close();}
});
