import {ownerAssurance} from '../security/owner-session.mjs';
import express from 'express';
import {boundedText,probeSearchReadiness} from './candidate-search-readiness.mjs';

const paths=['/ta','/en','/hi','/api/menu'];
const outlet='valayapatty-namakkal';
const menuUnknown=(state)=>({state,reportedItems:null,reportedSyncAt:null});
/** Exact website public menu contract; never treats unavailable as an empty catalogue. */
export function classifyPublicMenu(value,now=Date.now()){
 if(!value||typeof value!=='object'||Array.isArray(value)||value.outletId!==outlet||!Array.isArray(value.items)||!Array.isArray(value.categories)||value.items.length>5000||value.categories.length>5000)return menuUnknown('invalid');
 if(value.status==='unavailable'&&value.source==='unavailable'&&value.items.length===0&&value.categories.length===0&&value.syncedAt===null)return menuUnknown('unavailable');
 if(value.status!=='ok'||value.source!=='paanagam_ai_pos'||typeof value.syncedAt!=='string')return menuUnknown('invalid');
 const time=Date.parse(value.syncedAt);
 if(!Number.isFinite(time)||time>now+60000)return menuUnknown('invalid');
 const ids=new Set();
 for(const item of value.items){
  if(!item||typeof item.id!=='string'||!item.id.trim()||item.id.length>200||ids.has(item.id))return menuUnknown('invalid');
  ids.add(item.id);
 }
 return {state:'reported',reportedItems:ids.size,reportedSyncAt:new Date(time).toISOString()};
}
async function probe(path,request){
  const started=Date.now(),isMenu=path==='/api/menu';
  try {
    const response=await request('https://96degree.co.in'+path,{
      method:'GET',redirect:'manual',credentials:'omit',cache:'no-store',
      signal:AbortSignal.timeout(8000)
    });
    const type=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    const expected=isMenu?'application/json':'text/html';
    const available=response.status===200&&type===expected;
    let menu;
    if(isMenu&&available){
      try{menu=classifyPublicMenu(JSON.parse(await boundedText(response)));}catch{menu=menuUnknown('invalid');}
    }else{
      await response.body?.cancel();
      if(isMenu)menu=menuUnknown('not_checked');
    }
    return {path,status:response.status,available,elapsedMs:Date.now()-started,...(isMenu?{menu}:{})};
  }catch{return {path,status:null,available:false,elapsedMs:Date.now()-started,...(isMenu?{menu:menuUnknown('not_checked')}:{})};}
}

export function createStorefrontRouter({scope,authorize},request=fetch){
  if(scope.organizationId!=='paanagam'||scope.outletId!=='branch_valayapatty')throw Error('Unexpected outlet');
  const router=express.Router();
  let last,lastSearch;
  router.get('/',async(req,res)=>{
    res.set('Cache-Control','no-store');
    if(Object.keys(req.query).length)return res.sendStatus(400);
    try{
      const a=await authorize({authorization:req.get('authorization'),...scope});
      if(!a?.ok||!ownerAssurance(a)||a.role!=='OWNER'||a.organizationId!==scope.organizationId||a.outletId!==scope.outletId)return res.sendStatus(403);
      const now=Date.now();
      if(!last||now-last.started>=60000){
        last={started:now,results:Promise.all(paths.map(path=>probe(path,request)))};
      }
      const check=last;
      res.json({checkedAt:new Date(check.started).toISOString(),results:await check.results});
    }catch{res.sendStatus(503);}
  });
  router.get('/search-readiness',async(req,res)=>{
    res.set('Cache-Control','no-store');
    if(Object.keys(req.query).length)return res.sendStatus(400);
    try{
      const a=await authorize({authorization:req.get('authorization'),...scope});
      if(!a?.ok||!ownerAssurance(a)||a.role!=='OWNER'||a.organizationId!==scope.organizationId||a.outletId!==scope.outletId)return res.sendStatus(403);
      const now=Date.now();
      if(!lastSearch||now-lastSearch.started>=60000)lastSearch={started:now,report:probeSearchReadiness(request)};
      const check=lastSearch;
      res.json({checkedAt:new Date(check.started).toISOString(),...await check.report});
    }catch{res.sendStatus(503);}
  });
  return router;
}
