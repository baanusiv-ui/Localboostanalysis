import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {boundedText,inspectSitemap,inspectRobots} from '../src/services/candidate-search-readiness.mjs';
import {createStorefrontRouter,classifyPublicMenu} from '../src/services/candidate-storefront.mjs';

test('only matching MFA owner may check fixed paths, never follows redirects or forwards credentials',async()=>{
 const scope={organizationId:'paanagam',outletId:'branch_valayapatty'};
 let aal='aal1',outletId=scope.outletId;
 const requests:Array<[string,RequestInit]>=[];
 const request=async(url:RequestInfo|URL,options?:RequestInit)=>{
  requests.push([String(url),options!]);
  if(String(url).endsWith('/hi'))throw Error('timeout');
  return new Response('',{status:String(url).endsWith('/ta')?302:200,headers:{'content-type':'text/html; charset=utf-8'}});
 };
 const app=express();
 app.use(createStorefrontRouter({scope,authorize:async()=>({...scope,ok:true,role:'OWNER',aal,outletId})},request));
 const server=app.listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 const addr=server.address();assert.ok(addr&&typeof addr!=='string');
 const read=(query='')=>fetch('http://127.0.0.1:'+addr.port+'/'+query,{headers:{authorization:'Bearer fixture'}});
 try{
  assert.equal((await read()).status,403);
  aal='aal2';outletId='other';
  assert.equal((await read()).status,403);
  outletId=scope.outletId;
  assert.equal((await read('?url=other')).status,400);
  assert.equal(requests.length,0);
  const data=await (await read()).json();
  assert.deepEqual(data.results.map((r:{available:boolean})=>r.available),[false,true,false,false]);
  await read();
  assert.deepEqual(requests.map(([url])=>url),['ta','en','hi','api/menu'].map(p=>'https://96degree.co.in/'+p));
  for(const [,options] of requests){
   assert.equal(options.redirect,'manual');
   assert.equal(options.headers,undefined);
   assert.equal(options.credentials,'omit');
  }
  aal='aal1';assert.equal((await read()).status,403);
 }finally{server.close();}
});


const now=Date.parse('2026-12-26T12:00:00Z');
const good={status:'ok',source:'paanagam_ai_pos',outletId:'valayapatty-namakkal',syncedAt:'2026-12-26T11:59:00Z',items:[{id:'actual-fixture',name:'not returned'}],categories:[]};
const unavailable={status:'unavailable',source:'unavailable',outletId:'valayapatty-namakkal',syncedAt:null,items:[],categories:[]};
test('HTTP 200 unavailable menu differs from a reported zero; foreign/malformed/duplicate responses fail closed',()=>{
 assert.deepEqual(classifyPublicMenu(unavailable,now),{state:'unavailable',reportedItems:null,reportedSyncAt:null});
 assert.deepEqual(classifyPublicMenu(good,now),{state:'reported',reportedItems:1,reportedSyncAt:'2026-12-26T11:59:00.000Z'});
 assert.deepEqual(classifyPublicMenu({...good,items:[]},now),{state:'reported',reportedItems:0,reportedSyncAt:'2026-12-26T11:59:00.000Z'});
 for(const value of [{...good,outletId:'foreign'},{...good,source:'fallback'},{...good,syncedAt:null},{...good,syncedAt:'2026-12-27T00:00:00Z'},{...good,items:[{id:'x'},{id:'x'}]},null,{...unavailable,items:[{}]}]){
  assert.deepEqual(classifyPublicMenu(value,now),{state:'invalid',reportedItems:null,reportedSyncAt:null});
 }
});
test('authorized menu probe reports semantic failure despite reachable HTTP 200, and never returns menu contents',async()=>{
 const scope={organizationId:'paanagam',outletId:'branch_valayapatty'};
 let json:unknown=unavailable;
 const request=async(url:RequestInfo|URL)=>String(url).endsWith('/api/menu')?new Response(JSON.stringify(json),{status:200,headers:{'content-type':'application/json'}}):new Response('<html></html>',{status:200,headers:{'content-type':'text/html'}});
 const app=express();app.use(createStorefrontRouter({scope,authorize:async()=>({ok:true,...scope,aal:'aal2',role:'OWNER'})},request));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 const addr=server.address();assert.ok(addr&&typeof addr!=='string');
 try{const response=await fetch('http://127.0.0.1:'+addr.port+'/');const result=await response.json();const menu=result.results[3];
 assert.equal(menu.available,true);assert.equal(menu.status,200);assert.deepEqual(menu.menu,{state:'unavailable',reportedItems:null,reportedSyncAt:null});assert.equal(menu.items,undefined);assert.equal(menu.source,undefined);
 }finally{server.close();}
});

test('public search readiness checks only fixed paths after MFA and distinguishes missing or contradictory evidence',async()=>{
 const scope={organizationId:'paanagam',outletId:'branch_valayapatty'};
 let aal='aal1';
 const requests:Array<[string,RequestInit]>=[];
 const app=express();
 const request=async(url:RequestInfo|URL,options?:RequestInit)=>{
  requests.push([String(url),options!]);
  const path=new URL(String(url)).pathname;
  if(path==='/robots.txt')return new Response('User-agent: GPTBot\nAllow: /\nDisallow: /\nUser-agent: Googlebot\nAllow: /admin',{headers:{'content-type':'text/plain'}});
  if(path==='/sitemap.xml')return new Response('<urlset><url><loc>https://96degree.co.in/en/menu</loc></url></urlset>',{headers:{'content-type':'application/xml'}});
  if(path==='/en/menu')return new Response('',{headers:{'content-type':'text/html','X-Robots-Tag':'noindex'}});
  return new Response('',{status:302,headers:{location:'https://other.example'}});
 };
 app.use(createStorefrontRouter({scope,authorize:async()=>({ok:true,...scope,aal,role:'OWNER'})},request));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 const addr=server.address();assert.ok(addr&&typeof addr!=='string');
 const get=(q='')=>fetch('http://127.0.0.1:'+addr.port+'/search-readiness'+q,{headers:{Authorization:'Bearer fixture'}});
 try{
  assert.equal((await get()).status,403);
  aal='aal2';assert.equal((await get('?url=https://evil.example')).status,400);assert.equal(requests.length,0);
  const data=await (await get()).json();
  assert.deepEqual(data.robots.evidence.find((r:any)=>r.agent==='GPTBot'),{agent:'GPTBot',policies:Array(4).fill('conflict'),namedGroup:true,allowRoot:true,disallowRoot:true});
  assert.deepEqual(data.robots.evidence.find((r:any)=>r.agent==='Googlebot'),{agent:'Googlebot',policies:Array(4).fill('unmatched'),namedGroup:true,allowRoot:false,disallowRoot:false});
  assert.deepEqual(data.sitemap.evidence,{reportedUrls:1,landing:[{path:'/en/menu',listed:true},{path:'/valayapatty-cafe',listed:false},{path:'/ta/menu',listed:false},{path:'/hi/menu',listed:false}]});
  assert.deepEqual(data.pages.map((r:any)=>r.evidence),[{xRobotsTagPresent:true,headerTokens:['noindex'],html:null},null,null,null]);
  await get();assert.equal(requests.length,6);
  for(const [url,options] of requests){assert.ok(url.startsWith('https://96degree.co.in/'));assert.equal(options.redirect,'manual');assert.equal(options.credentials,'omit');assert.equal(options.headers,undefined);}
 }finally{server.close();}
});

test('search audit bounds payloads and rejects unsupported sitemap rather than reporting zero',async()=>{
 await assert.rejects(boundedText(new Response('oversize'),3),/exceeds bound/);
 for(const value of ['<urlset></urlset>','<sitemapindex/>','<urlset><url><loc>https://other.example/</loc></url></urlset>','<!DOCTYPE urlset><urlset><url><loc>https://96degree.co.in/en/menu</loc></url></urlset>'])assert.throws(()=>inspectSitemap(value));
 const report=inspectSitemap('<urlset><url><loc>https://96degree.co.in/en/menu</loc><image:image><image:loc>https://96degree.co.in/image.jpg</image:loc></image:image></url></urlset>');
 assert.equal(report.reportedUrls,1);
 assert.equal(inspectRobots('User-agent: *\nAllow: /').find(x=>x.agent==='Googlebot')?.namedGroup,false);
});
test('fixed paths use exact groups, longest prefix, wildcard fallback and unknown patterns',async()=>{
 const {inspectRobots}=await import('../src/services/candidate-search-readiness.mjs');
 const rows=inspectRobots('User-agent: *\nDisallow: /\nAllow: /ta/\nUser-agent: Googlebot\nDisallow: /hi/\nUser-agent: GPTBot\nDisallow: /*?');
 assert.deepEqual(rows.find(a=>a.agent==='Googlebot')?.policies,['unmatched','unmatched','unmatched','disallow']);
 assert.deepEqual(rows.find(a=>a.agent==='Bingbot')?.policies,['disallow','disallow','allow','disallow']);
 assert.deepEqual(rows.find(a=>a.agent==='GPTBot')?.policies,Array(4).fill('unsupported'));
});
