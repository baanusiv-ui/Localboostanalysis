import express from 'express';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setupHandler} from './enrollment-eligibility.mjs';

// Separate origin. Never mount business APIs or serve the repository root.
export function ownerSetupHost({publishable,canEnroll}){
 const app=express();
 app.disable('x-powered-by');
 app.use((_req,res,next)=>{
  res.set({'Cache-Control':'no-store','Content-Security-Policy':"frame-ancestors 'none'",
   'X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex'});
  next();
 });
 app.get('/config.json',(_req,res)=>res.json({publishableKey:publishable}));
 app.get('/api/candidate/enrollment-eligibility',setupHandler(canEnroll));
 for(const asset of ['index.html','app.js','style.css']){
  const paths=asset==='index.html'?['/','/index.html']:['/'+asset];
  app.get(paths,(_req,res)=>res.sendFile(resolve('dist-owner-enrolment',asset),{cacheControl:false}));
 }
 app.use((_req,res)=>res.sendStatus(404));
 return app;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const port=Number(process.env.PORT??8080);
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid port');
 const {createCandidateRuntime}=await import('./server.mjs');
 const runtime=await createCandidateRuntime();
 const server=ownerSetupHost(runtime).listen(port,'127.0.0.1');
 for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>server.close(()=>runtime.pool.end()));
}
