import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {createCandidateSearchRouter,validateSearchEvidence} from '../src/services/candidate-search-router.mjs';
const scope={organizationId:'paanagam',outletId:'branch_valayapatty'};
const row={documentId:'gsc:96degree.co.in:2026-12-14:2026-12-19',startDate:'2026-12-14',endDate:'2026-12-19',retrievedAt:'2026-12-21T08:30:00Z',impressions:13,clicks:0,position:5.2308};
test('search period validation strips extra fields and rejects invalid dates, counts, IDs and position',()=>{
 const now=Date.parse('2026-12-21T10:00:00Z');
 assert.deepEqual(validateSearchEvidence({...row,secret:'not returned'},'searchconsole',now),{startDate:row.startDate,endDate:row.endDate,retrievedAt:'2026-12-21T08:30:00.000Z',clicks:0,impressions:13,position:5.2308});
 for(const invalid of [{...row,clicks:14},{...row,impressions:0},{...row,position:0},{...row,documentId:'foreign'},{...row,endDate:'2026-02-30'},{...row,retrievedAt:'2027-01-01'}])assert.throws(()=>validateSearchEvidence(invalid,'searchconsole',now));
});
test('only a scoped verified owner can read fixed provider reports; no writes or arbitrary queries',async()=>{
 let role='OWNER',aal='aal2',outlet=scope.outletId,reads=0;
 const app=express();app.use('/search',createCandidateSearchRouter({scope,authorize:async(req:typeof scope&{authorization?:string})=>req.authorization==='Bearer test'?{ok:true,role,aal,...scope,outletId:outlet}:{ok:false,status:403},query:async(sql:string,args:unknown[])=>{reads++;assert.match(sql,/^select /);assert.deepEqual(args.slice(0,2),['paanagam','branch_valayapatty']);assert.ok(['searchconsole','googleanalytics4'].includes(String(args[2])));return {rows:[]};}}));
 const server=await new Promise<import('node:http').Server>(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});const addr=server.address();assert.ok(addr&&typeof addr!=='string');const url='http://127.0.0.1:'+addr.port+'/search';const get=(path='',token=true,method='GET')=>fetch(url+path,{method,headers:token?{authorization:'Bearer test'}:{}});
 try{assert.equal((await get('',false)).status,403);role='VIEWER';assert.equal((await get()).status,403);role='OWNER';aal='aal1';assert.equal((await get()).status,403);aal='aal2';outlet='other';assert.equal((await get()).status,403);outlet=scope.outletId;assert.equal((await get('?account=other')).status,400);assert.equal((await get('',true,'POST')).status,405);assert.equal(reads,0);const res=await get();assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');assert.deepEqual(await res.json(),{ok:true,source:'Windsor.ai',syncMode:'manual_import',searchconsole:null,googleanalytics4:null});assert.equal(reads,2);}finally{await new Promise(resolve=>server.close(resolve));}
});
