// Isolated PBOS sales-intelligence endpoint. No browser-supplied tenant or role.
import express from 'express';
import {readPosCandidateSnapshot} from './pos-pbos-exchange.ts';
export function createPbosCandidateExchangeRouter({authorize,query,scope,enabled=()=>process.env.PAANAGAM_SUPABASE_CANDIDATE==='1'&&process.env.POS_PBOS_EXCHANGE_REHEARSAL==='1'}){
 if(typeof authorize!=='function'||typeof query!=='function'||scope?.organizationId!=='paanagam'||scope?.outletId!=='branch_valayapatty')throw Error('Approved PBOS scope required');
 const router=express.Router();
 router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
 router.get('/daily',async(req,res)=>{
  try{
   if(!enabled())return res.status(503).json({ok:false,state:'disabled'});
   const a=await authorize({authorization:req.get('authorization'),organizationId:scope.organizationId,outletId:scope.outletId});
   if(!a?.ok||a.organizationId!==scope.organizationId||a.outletId!==scope.outletId||!['OWNER','MANAGER'].includes(a.role)||a.aal!=='aal2')return res.status(a?.status===503?503:403).json({ok:false});
   const day=req.query.day;
   if(Object.keys(req.query).some(k=>k!=='day')||typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day+'T00:00:00Z').toISOString().slice(0,10)!==day)return res.status(400).json({ok:false});
   const r=await readPosCandidateSnapshot(query,a,day);
   return res.json({ok:true,...r,day});
  }catch{return res.status(503).json({ok:false,state:'unavailable'});}
 });
 router.use((_req,res)=>res.status(405).json({ok:false}));
 return router;
}
