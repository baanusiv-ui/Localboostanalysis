import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {createStorefrontRouter} from '../src/services/candidate-storefront.mjs';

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
