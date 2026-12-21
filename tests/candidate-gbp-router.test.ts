import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {createCandidateGbpRouter,validateGbpRows} from '../src/services/candidate-gbp-router.mjs';
const scope={organizationId:'paanagam',outletId:'branch_valayapatty'};
const row={documentId:'gbp:10795263805288867929:2026-12-14',day:'2026-12-14',retrievedAt:'2026-12-21T08:30:00Z',impressions:5,callClicks:0,directionRequests:1,websiteClicks:0};
test('GBP import validation rejects malformed, duplicate and nonnumeric data, never returns extra fields',()=>{
 const now=Date.parse('2026-12-21T10:00:00Z');
 assert.deepEqual(validateGbpRows([{...row,token:'not forwarded'}],now),[{day:row.day,retrievedAt:'2026-12-21T08:30:00.000Z',impressions:5,callClicks:0,directionRequests:1,websiteClicks:0}]);
 for(const rows of [[row,row],[{...row,impressions:-1}],[{...row,callClicks:null}],[{...row,day:'2026-02-30'}],[{...row,retrievedAt:'2027-01-01'}]])assert.throws(()=>validateGbpRows(rows,now));
});
test('GBP endpoint denies non-owner, cross-outlet and query injection; reads only the fixed scoped provider',async()=>{
 let role='OWNER',aal='aal2',foreign=false,reads=0;
 const app=express();app.use('/gbp',createCandidateGbpRouter({scope,authorize:async(req:typeof scope&{authorization?:string})=>req.authorization==='Bearer test'?{ok:true,role,aal,...scope,outletId:foreign?'other':scope.outletId}:{ok:false,status:403},query:async(sql:string,args:unknown[])=>{reads++;assert.match(sql,/^select /);assert.deepEqual(args,['paanagam','branch_valayapatty','locations/10795263805288867929','gbp:10795263805288867929:%']);return {rows:[]};}}));
 const server=await new Promise<import('node:http').Server>(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
 const addr=server.address();assert.ok(addr&&typeof addr!=='string');
 const url='http://127.0.0.1:'+addr.port+'/gbp';
 const get=(path='',token=true,method='GET')=>fetch(url+path,{method,headers:token?{authorization:'Bearer test'}:{}});
 try{
  assert.equal((await get('',false)).status,403);
  role='VIEWER';assert.equal((await get()).status,403);role='OWNER';aal='aal1';assert.equal((await get()).status,403);aal='aal2';foreign=true;assert.equal((await get()).status,403);foreign=false;
  assert.equal((await get('?outlet=other')).status,400);assert.equal((await get('',true,'POST')).status,405);assert.equal(reads,0);
  const r=await get();assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');assert.deepEqual(await r.json(),{ok:true,source:'Google Business Profile via Windsor.ai',syncMode:'manual_import',rows:[]});assert.equal(reads,1);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
