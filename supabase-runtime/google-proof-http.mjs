// Source-only HTTP boundary for the PBOS session-bound Google proof exchange.
// Do not mount until the broker, trusted Google verifier, ingress limits and
// explicit owner policy are reviewed. No credentials in URLs or error responses.
import {randomBytes} from 'node:crypto';
import {createGoogleChallenge,publicGoogleChallenge} from './google-proof-exchange.mjs';
const cookieName='__Host-pbos_google_proof';
const hex=/^[a-f0-9]{64}$/;
const jwt=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const cookie=(secret,maxAge)=>cookieName+'='+secret+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+maxAge;
function readBrowserSecret(header){
 if(typeof header!=='string'||header.length>8192)return null;
 const values=header.split(';').map(x=>x.trim()).filter(x=>x.startsWith(cookieName+'=')).map(x=>x.slice(cookieName.length+1));
 return values.length===1&&hex.test(values[0])?values[0]:null;
}
export function createPbosGoogleProofHandlers({origin,store,exchange,enabled=false,now=()=>Math.floor(Date.now()/1000)}={}){
 let url;try{url=new URL(origin);}catch{throw Error('Exact HTTPS origin required');}
 if(url.protocol!=='https:'||url.origin!==origin||typeof store?.issue!=='function'||typeof exchange!=='function'||typeof enabled!=='boolean')throw Error('Trusted PBOS proof route adapters required');
 let windowStart=-1,count=0,inFlight=0;
 const reply=(res,status,body)=>res.status(status).json(body);
 const denied=(res,status)=>reply(res,status,{ok:false});
 const valid=req=>req.method==='POST'&&req.headers?.origin===origin&&
  /^application\/json(?:\s*;|$)/i.test(req.headers?.['content-type']??'')&&
  (!req.headers?.['sec-fetch-site']||req.headers['sec-fetch-site']==='same-origin');
 const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
 const protect=handler=>async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
  if(!enabled)return denied(res,404);
  if(!valid(req)||!plain(req.body))return denied(res,403);
  // Bounded process-wide backstop, not a substitute for ingress rate limiting.
  const stamp=now();if(!Number.isSafeInteger(stamp)||stamp<=0)return denied(res,503);
  if(windowStart<0||stamp>=windowStart+60){windowStart=stamp;count=0;}
  if(count>=60||inFlight>=4)return denied(res,429);
  count++;inFlight++;
  try{return await handler(req,res,stamp);}catch{return denied(res,503);}finally{inFlight--;}
 };
 return {
  challenge:protect(async(req,res,stamp)=>{
   if(Object.keys(req.body).length!==0)return denied(res,400);
   const secret=randomBytes(32).toString('hex');
   const challenge=createGoogleChallenge('pbos',secret,stamp);
   await store.issue(challenge);
   res.setHeader('Set-Cookie',cookie(secret,300));
   return reply(res,200,publicGoogleChallenge(challenge));
  }),
  verify:protect(async(req,res)=>{
   const {id,credential}=req.body;
   const secret=readBrowserSecret(req.headers?.cookie);
   if(Object.keys(req.body).length!==2||!hex.test(id??'')||typeof credential!=='string'||credential.length>16384||!jwt.test(credential)||!secret)return denied(res,400);
   // Retire the browser challenge regardless of exchange result. Database
   // reservation/consumption is the authoritative replay boundary.
   res.setHeader('Set-Cookie',cookie('',0));
   const result=await exchange({id,browserSecret:secret,credential});
   if(result?.ok!==true||typeof result.accessToken!=='string'||!result.accessToken||typeof result.refreshToken!=='string'||!result.refreshToken)return denied(res,401);
   return reply(res,200,{ok:true,accessToken:result.accessToken,refreshToken:result.refreshToken});
  })
 };
}
