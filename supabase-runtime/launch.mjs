import {setupHandler} from './enrollment-eligibility.mjs';
import express from 'express';
import {resolve} from 'node:path';
import {createCandidateRuntime} from './server.mjs';
import {createPbosCandidateExchangeRouter} from '../src/services/pbos-candidate-exchange-router.mjs';
import {callbackPaths,createPbosCallback,createWhatsappReadinessRouter,createPbosInboxReadRouter,whatsappConfigurationState} from '../src/services/candidate-whatsapp.mjs';

const runtime=await createCandidateRuntime();
const app=express();
app.disable('x-powered-by');
app.use((_req,res,next)=>{
 const gsi=process.env.PBOS_GOOGLE_LOGIN_PREVIEW==='1';
 const scriptSrc=gsi?"'self' https://accounts.google.com/gsi/client":"'self'";
 const styleSrc=runtime.googleProof?"'self' 'unsafe-inline' https://accounts.google.com/gsi/style":"'self' 'unsafe-inline'";
 const frameSrc=gsi?"https://accounts.google.com/gsi/":"'none'";
 const authOrigin=runtime.supabaseUrl??'https://dmazzhiyljwxwthkzsuv.supabase.co';
 const connectSrc=gsi?`'self' ${authOrigin} https://accounts.google.com/gsi/`:`'self' ${authOrigin}`;
 res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Content-Security-Policy':`default-src 'self'; script-src ${scriptSrc}; style-src ${styleSrc}; img-src 'self' data:; connect-src ${connectSrc}; frame-src ${frameSrc}; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`});
 if(runtime.googleProof)res.set('Cross-Origin-Opener-Policy','same-origin-allow-popups');
 next();
});
app.get('/api/candidate/config',(_req,res)=>res.json({publishableKey:runtime.publishable,supabaseUrl:runtime.supabaseUrl,mode:runtime.mode??'production',googleLoginPreview:process.env.PBOS_GOOGLE_LOGIN_PREVIEW==='1',googleProofRehearsal:Boolean(runtime.googleProof)}));
app.get('/api/candidate/readiness',async(_req,res)=>{
 let dbOk=false;
 try{await runtime.pool.query('SELECT 1');dbOk=true;}catch{dbOk=false;}
 const retained=process.env.PBOS_RETAINED_CANDIDATE==='1';
 const whatsappStatus=whatsappConfigurationState(runtime,retained,dbOk);
 const googleLogin=process.env.PBOS_GOOGLE_LOGIN_PREVIEW==='1';
 const status=!dbOk?'unavailable':(retained&&whatsappStatus!=='unavailable')?'ok':'degraded';
 return res.status(dbOk?200:503).json({
  ok:dbOk,
  status,
  process:'up',
  dependencies:{database:dbOk?'ready':'unavailable',retainedSections:retained?'ready':'disabled',whatsappInbox:whatsappStatus,googleLogin:googleLogin?'ready':'disabled'}
 });
});
// Candidate proof rehearsal is off by default; it does not grant business access.
if(runtime.googleProof){
 const json=express.json({limit:'20kb',strict:true});
 app.post('/api/candidate/google-proof/challenge',json,runtime.googleProof.challenge);
 app.post('/api/candidate/google-proof/verify',json,runtime.googleProof.verify);
}
app.get('/api/candidate/enrollment-eligibility',setupHandler(runtime.canEnroll));
app.get('/api/candidate/session',async(req,res)=>{
 try{
  const r=await runtime.authorize({authorization:req.get('authorization'),...runtime.scope});
  if(!r.ok)return res.status(r.status).json({ok:false});
  return res.json({ok:true,role:r.role,aal:r.aal,singleFactorVerified:r.singleFactorVerified===true,organizationId:r.organizationId,outletId:r.outletId,retained:process.env.PBOS_RETAINED_CANDIDATE==='1'});
 }catch{return res.status(503).json({ok:false});}
});

if(process.env.PBOS_RETAINED_CANDIDATE==='1'){
 if(runtime.mode!=='staging'&&process.env.PBOS_WHATSAPP_INBOX_ENABLED==='1'){
  app.use(callbackPaths,createPbosCallback(runtime));
 }
 app.use('/api/candidate/whatsapp-readiness',createWhatsappReadinessRouter(runtime));
 app.use('/api/candidate/whatsapp-inbox',createPbosInboxReadRouter(runtime));
 const {readSection}=await import('../src/services/retained-sections.mjs');
 const {createCandidateGbpRouter}=await import('../src/services/candidate-gbp-router.mjs');
 app.use('/api/candidate/gbp-performance',createCandidateGbpRouter(runtime));
 const {createCandidateCitationRouter}=await import('../src/services/candidate-citation-router.mjs');
 app.use('/api/candidate/citations',createCandidateCitationRouter(runtime));
 const {approvedRouter}=await import('../src/services/approved-router.mjs');
 app.use('/api/candidate/approved-evidence',approvedRouter(runtime));
 const {createCandidateSearchRouter}=await import('../src/services/candidate-search-router.mjs');
 app.use('/api/candidate/search-evidence',createCandidateSearchRouter(runtime));
 const {createCandidateGrowthIndexRouter}=await import('../src/services/candidate-growth-index.mjs');
 app.use('/api/candidate/growth-index',createCandidateGrowthIndexRouter(runtime));
 const {createCandidateReviewRouter}=await import('../src/services/candidate-review-router.mjs');
 app.use('/api/candidate/review-evidence',createCandidateReviewRouter(runtime));
 const {createCandidateReviewRequestRouter}=await import('../src/services/candidate-review-request-router.mjs');
 app.use('/api/candidate/review-requests',createCandidateReviewRequestRouter(runtime));
 const {createStorefrontRouter}=await import('../src/services/candidate-storefront.mjs');
 app.use('/api/candidate/storefront',createStorefrontRouter(runtime));
 const {createCandidateProviderRouter}=await import('../src/services/candidate-provider-router.mjs');
 app.use('/api/candidate/provider-evidence',createCandidateProviderRouter(runtime));
 const {createCandidateFacilitiesRouter}=await import('../src/services/candidate-facilities-router.mjs');
 app.use('/api/candidate/facilities',createCandidateFacilitiesRouter(runtime));
 app.get('/api/candidate/intelligence',async(req,res)=>{
  try{return res.json({rows:await readSection(runtime,req.get('authorization'),req.query.section)});}
  catch{return res.status(403).json({ok:false});}
 });
}
app.use('/api/candidate/pos-exchange',createPbosCandidateExchangeRouter(runtime));
app.use('/api',(_req,res)=>res.status(404).json({ok:false}));
app.use(express.static(resolve('dist-supabase-candidate'),{index:false,fallthrough:true}));
app.get('/',(_req,res)=>res.redirect('/supabase-candidate.html'));
const studio=process.argv.includes('--studio');
const port=Number(process.env.PORT??(studio?3000:8080));
if(!Number.isInteger(port)||port<1||port>65535){await runtime.pool.end();throw Error('Invalid port');}
const server=app.listen(port,studio||process.env.RENDER==='true'?'0.0.0.0':'127.0.0.1',()=>console.log('Isolated PBOS candidate listening'));
for(const sig of ['SIGTERM','SIGINT'])process.once(sig,()=>server.close(async()=>{await runtime.pool.end();process.exit(0);}));
