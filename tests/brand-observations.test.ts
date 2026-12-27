import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {brandPeriod,compareBrand,months} from '../src/services/brand-observations.mjs';
import {createCandidateSearchRouter} from '../src/services/candidate-search-router.mjs';
const scope={organizationId:'paanagam',outletId:'branch_valayapatty'};
const sample={queryId:'q1',query:'Where is the café?',language:'en',engine:'Example',model:'Model',version:'1.0',geography:'Namakkal',observedAt:'2025-01-01T00:00:00.000Z',state:'mentioned',citations:['https://example.org/path'],evidenceRef:'r1'};
const doc={...scope,month:'2025-01',schemaVersion:1,source:'reviewed_manual_observation',approvedAt:'2024-11-01T00:00:00.000Z',reviewedAt:'2025-02-01T00:00:00.000Z',approvalRef:'owner1',setId:'set1',samples:[sample]};
const project=(v:any)=>brandPeriod(v,scope,v.month);
test('monthly evidence uses IST boundaries, exact identity and eligible answer pairs',()=>{
 assert.deepEqual(months('2025-01'),['2025-01','2024-12']);
 assert.throws(()=>months('2025-13'));
 const old={...sample,observedAt:'2024-12-01T00:00:00.000Z',state:'not_mentioned',citations:[]};
 const prior=project({...doc,month:'2024-12',samples:[old]}).report;
 const current=project({...doc,samples:[{...sample,observedAt:'2024-12-31T18:30:00.000Z',secret:'omit'}]}).report;
 assert.equal(compareBrand(current,prior).change,1);
 assert.ok(!JSON.stringify(current).includes('secret'));
 for(const key of ['engine','version','language','queryId','query','model','geography']){
  const before=project({...doc,month:'2024-12',samples:[{...old,[key]:key==='language'?'ta':'different'}]});
  assert.equal(before.state,'reported');
  assert.equal(compareBrand(current,before.report).matched,0);
 }
 for(const state of ['blocked','no_result','missing']){
  const r=project({...doc,samples:[{...sample,state,citations:null,...(state==='missing'?{observedAt:null,evidenceRef:null}:{})}]});
  const result=compareBrand(r.report,prior);
  assert.equal(result.answered,0);assert.equal(result.change,null);
 }
});
test('reject scope, timing, unsafe citations, duplicate samples and missing approval',()=>{
 for(const change of [{organizationId:'other'},{outletId:'other'},{approvalRef:''},{samples:[sample,sample]},
  ...[{citations:['javascript:alert(1)']},{citations:['https://example.org/?id=private']},{state:'blocked'},{observedAt:'2025-02-01T00:00:00.000Z'}].map(v=>({samples:[{...sample,...v}]}))])
  assert.equal(project({...doc,...change}).state,'invalid');
});
test('only exact owner MFA reads two bounded documents with no arbitrary filters or writes',async()=>{
 const owner={ok:true,...scope,role:'OWNER',aal:'aal2'};
 let actor=owner;
 const ids:string[]=[];
 const app=express();
 app.use(createCandidateSearchRouter({scope,authorize:async()=>actor,query:async(sql:string,args:string[])=>{
  assert.match(sql,/organization_id=\$1 and outlet_id=\$2/);
  assert.deepEqual(args.slice(0,2),Object.values(scope));ids.push(args[2]);
  return {rows:args[2].endsWith(doc.month)?[{documentId:args[2],body:doc}]:[]};
 }}));
 const server=app.listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 try{
  const address=server.address();assert.ok(address&&typeof address==='object');
  const url='http://127.0.0.1:'+address.port+'/brand-observations?month=2025-01';
  for(const patch of [{organizationId:'wrong'},{outletId:'wrong'},{role:'VIEWER'},{aal:'aal1'}]){
   actor={...owner,...patch};assert.equal((await fetch(url)).status,403);
  }
  actor=owner;assert.equal((await fetch(url+'&scope=other')).status,400);
  assert.equal((await fetch(url,{method:'POST'})).status,405);assert.equal(ids.length,0);
  const res=await fetch(url);assert.equal(res.headers.get('cache-control'),'no-store');
  assert.deepEqual((await res.json()).reports.map((r:any)=>r.state),['reported','missing']);
  assert.deepEqual(ids,['brand-observations:v1:2025-01','brand-observations:v1:2024-12']);
 }finally{server.close();}
});
