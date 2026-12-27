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

import {validateDimensionReport,keywordReviewCandidate} from '../src/services/search-dimension-evidence.mjs';
const dims={schemaVersion:2,provider:'searchconsole',accountId:'sc-domain:96degree.co.in',source:'windsor_ai_verified_read',syncMode:'manual_import',coverage:'returned_rows_only',aggregation:'query_page_period_rows',documentId:'gsc-query-page:96degree.co.in:2026-12-14:2026-12-19',startDate:'2026-12-14',endDate:'2026-12-19',retrievedAt:'2026-12-21T08:30:00Z',rows:[{query:'fixture café',page:'https://96degree.co.in/en/menu',clicks:0,impressions:20,position:12}]};
test('dimension reports are scoped, unique and non-additive; AI metrics have their own contract',()=>{
 const now=Date.parse('2026-12-21T10:00:00Z');
 const r=validateDimensionReport({...dims,rows:[{...dims.rows[0],secret:'not exposed'}]},'queryPage',now);
 assert.equal(r.rows[0].query,'fixture café');assert.equal('secret' in r.rows[0],false);
 assert.equal(keywordReviewCandidate(r.rows[0]),true);assert.equal(keywordReviewCandidate({...r.rows[0],impressions:1}),false);
 for(const bad of [{...dims,accountId:'foreign'},{...dims,coverage:'complete'},{...dims,rows:[...dims.rows,...dims.rows]},{...dims,rows:[{...dims.rows[0],page:'https://evil.example/'}]},{...dims,rows:[{...dims.rows[0],page:'https://96degree.co.in/en/menu?user=1'}]},{...dims,rows:[{...dims.rows[0],page:'https://96degree.co.in/ta/campaign'}]},{...dims,rows:[{...dims.rows[0],query:'email@example.com'}]},{...dims,rows:[{...dims.rows[0],impressions:0}]},{...dims,rows:[{...dims.rows[0],position:0}]}])assert.throws(()=>validateDimensionReport(bad,'queryPage',now));
 const ai={...dims,aggregation:'google_gen_ai_page_period_rows',documentId:dims.documentId.replace('gsc-query-page','gsc-gen-ai-page'),rows:[{page:dims.rows[0].page,searchType:'web',clicks:0,impressions:2}]};
 assert.deepEqual(validateDimensionReport(ai,'googleAiPage',now).rows,ai.rows);assert.throws(()=>validateDimensionReport(ai,'queryPage',now));
 assert.deepEqual(validateDimensionReport({...dims,rows:[]},'queryPage',now).rows,[]);
});
test('dimension route has independent missing/invalid reports and scoped read-only fixed inputs',async()=>{
 let aal='aal1',reads=0;
 const app=express();app.use('/search',createCandidateSearchRouter({scope,authorize:async()=>({ok:true,role:'OWNER',aal,...scope}),query:async(sql:string,args:unknown[])=>{
  reads++;assert.match(sql,/^select /);assert.match(sql,/octet_length/);assert.deepEqual(args.slice(0,2),[scope.organizationId,scope.outletId]);
  return {rows:args[2]==='query_page_period_rows'?[{documentId:dims.documentId,body:dims}]:[{documentId:'foreign',body:null}]};
 }}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const addr=server.address();assert.ok(addr&&typeof addr!=='string');const url='http://127.0.0.1:'+addr.port+'/search/dimensions';
 try{assert.equal((await fetch(url)).status,403);aal='aal2';assert.equal((await fetch(url+'?account=foreign')).status,400);assert.equal((await fetch(url,{method:'POST'})).status,405);assert.equal(reads,0);
 const r=await (await fetch(url)).json();assert.equal(r.queryPage.state,'reported');assert.equal(r.googleAiPage.state,'invalid');assert.equal(r.googleAiPage.report,null);assert.equal(reads,2);
 }finally{server.close();}
});

import {validateConversionReport} from '../src/services/conversion-dimension-evidence.mjs';
const ga={schemaVersion:2,provider:'googleanalytics4',accountId:'558347354',source:'windsor_ai_verified_read',syncMode:'manual_import',coverage:'returned_approved_rows_only',aggregation:'event_name_period_rows',documentId:'ga4-events:558347354:2026-12-14:2026-12-19',startDate:'2026-12-14',endDate:'2026-12-19',retrievedAt:'2026-12-21T08:30:00Z',rows:[{eventName:'view_menu',eventCount:2}]};
test('GA4 event counts and manual acquisition are independent and reject unapproved labels and duplicates',()=>{
 const now=Date.parse('2026-12-21T10:00:00Z');
 assert.deepEqual(validateConversionReport({...ga,rows:[{...ga.rows[0],userId:'not returned'}]},'events',now).rows,ga.rows);
 for(const bad of [{...ga,accountId:'foreign'},{...ga,coverage:'complete'},{...ga,rows:[...ga.rows,...ga.rows]},{...ga,rows:[{eventName:'call_click',eventCount:1}]},{...ga,rows:[{eventName:'whatsapp_click',eventCount:-1}]}])assert.throws(()=>validateConversionReport(bad,'events',now));
 const acq={...ga,aggregation:'manual_source_medium_period_rows',documentId:ga.documentId.replace('ga4-events','ga4-manual-acquisition'),rows:[{manualSource:'chatgpt.com',manualMedium:'(not set)',sessions:2}]};
 assert.deepEqual(validateConversionReport(acq,'manualAcquisition',now).rows,acq.rows);
 assert.throws(()=>validateConversionReport({...acq,rows:[{manualSource:'private@example.com',manualMedium:'organic',sessions:1}]},'manualAcquisition',now));
 assert.throws(()=>validateConversionReport(acq,'events',now));
 assert.deepEqual(validateConversionReport({...ga,rows:[]},'events',now).rows,[]);
});
test('conversion dimensions enforce owner MFA and only scoped read queries; missing is not zero',async()=>{
 let aal='aal1',reads=0;
 const app=express();app.use('/search',createCandidateSearchRouter({scope,authorize:async()=>({ok:true,role:'OWNER',aal,...scope}),query:async(sql:string,args:unknown[])=>{reads++;assert.match(sql,/^select /);assert.match(sql,/131072/);assert.deepEqual(args.slice(0,2),[scope.organizationId,scope.outletId]);return {rows:args[2]==='event_name_period_rows'?[{documentId:ga.documentId,body:ga}]:[]};}}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const addr=server.address();assert.ok(addr&&typeof addr!=='string');const url='http://127.0.0.1:'+addr.port+'/search/conversion-dimensions';
 try{assert.equal((await fetch(url)).status,403);aal='aal2';assert.equal((await fetch(url+'?provider=other')).status,400);assert.equal((await fetch(url,{method:'POST'})).status,405);assert.equal(reads,0);const r=await (await fetch(url)).json();assert.equal(r.events.state,'reported');assert.deepEqual(r.manualAcquisition,{state:'missing',report:null});assert.deepEqual(r.gbpCampaign,{state:'missing',report:null});assert.equal(reads,3);}finally{server.close();}
});
test('GBP campaign contract accepts only one exact tagged aggregate; absent rows are not zero',()=>{
 const now=Date.parse('2026-12-21T10:00:00Z'),row={manualSource:'google',manualMedium:'organic',manualCampaign:'gbp_valayapatty',sessions:0};
 const gbp={...ga,aggregation:'manual_gbp_campaign_period_rows',documentId:ga.documentId.replace('ga4-events','ga4-gbp-campaign'),rows:[row]};
 assert.deepEqual(validateConversionReport({...gbp,rows:[{...row,private:'not returned'}]},'gbpCampaign',now).rows,[row]);
 assert.deepEqual(validateConversionReport({...gbp,rows:[]},'gbpCampaign',now).rows,[]);
 for(const rows of [[row,row],[{...row,manualCampaign:'another'}],[{...row,manualSource:'gbp'}],[{...row,manualMedium:'cpc'}],[{...row,sessions:-1}]])assert.throws(()=>validateConversionReport({...gbp,rows},'gbpCampaign',now));
 assert.throws(()=>validateConversionReport(gbp,'manualAcquisition',now));
});

test('local observations deny cross-scope reads, require owner MFA and distinguish missing and invalid',async()=>{
 let access={...scope,role:'OWNER',aal:'aal2',ok:true};
 let reads=0;
 const app=express();
 app.use(createCandidateSearchRouter({scope,authorize:async()=>access,query:async(sql:string,args:string[])=>{
  assert.match(sql,/organization_id=\$1 and outlet_id=\$2/);
  assert.deepEqual(args,[scope.organizationId,scope.outletId]);
  return {rows:++reads===1?[]:[{body:{}}]};
 }}));
 const server=app.listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 try{
  const address=server.address();assert.ok(address&&typeof address==='object');
  const url='http://127.0.0.1:'+address.port+'/local-observations';
  const owner=access;
  for(const patch of [{outletId:'other'},{organizationId:'other'},{role:'VIEWER'},{aal:'aal1'}]){
   access={...owner,...patch};
   assert.equal((await fetch(url)).status,403);
  }
  access=owner;
  assert.equal((await fetch(url+'?outletId=other')).status,400);
  assert.equal((await fetch(url,{method:'POST'})).status,405);
  assert.equal(reads,0);
  for(const state of ['missing','invalid']){
   const response=await fetch(url);
   assert.equal(response.headers.get('cache-control'),'no-store');
   assert.deepEqual(await response.json(),{ok:true,state});
  }
 }finally{server.close();}
});
