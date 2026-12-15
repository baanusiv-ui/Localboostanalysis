// Chromium CDP smoke: all Supabase requests intercepted, no real emails or credentials.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const origin='https://paanagam-owner-enrolment.onrender.com';
const api='https://dmazzhiyljwxwthkzsuv.supabase.co';
const profile=await mkdtemp(join(tmpdir(),'paanagam-browser-'));
const chrome=spawn(process.env.CHROME_BIN||'google-chrome',['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--no-first-run','--remote-debugging-port=9222','--remote-debugging-address=127.0.0.1','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let ws,seq=0;const pending=new Map();const problems=[];let recoveryRequests=0,validRecovery=false;
try{
 let targets;
 for(let i=0;i<60;i++){try{targets=await (await fetch('http://127.0.0.1:9222/json/list')).json();if(targets.some(x=>x.type==='page'))break;}catch{}await delay(250);}
 assert.ok(targets?.some(x=>x.type==='page'),'Chromium not available');
 ws=new WebSocket(targets.find(x=>x.type==='page').webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
 const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
 ws.addEventListener('message',event=>{
  const m=JSON.parse(event.data);
  if(m.id){const p=pending.get(m.id);pending.delete(m.id);if(p){if(m.error)p.reject(Error(m.error.message));else p.resolve(m.result);}return;}
  if(m.method==='Runtime.exceptionThrown')problems.push(m.params.exceptionDetails.exception?.description?.split('\n')[0]?.slice(0,200)??'Runtime exception');
  if(m.method==='Log.entryAdded'&&m.params.entry.source==='security')problems.push('Browser security policy error: '+String(m.params.entry.text).replace(/https?:\/\/[^\s'\"]+/g,'[URL]').slice(0,240));
  if(m.method==='Fetch.requestPaused'){
   const {requestId,request}=m.params;
   void(async()=>{
    const url=new URL(request.url);
    if(url.origin!==api){await send('Fetch.continueRequest',{requestId});return;}
    const headers=[{name:'Access-Control-Allow-Origin',value:origin},{name:'Access-Control-Allow-Headers',value:'*'},{name:'Access-Control-Allow-Methods',value:'GET,POST,OPTIONS'},{name:'Content-Type',value:'application/json'}];
    let status=400,body={message:'Test only'};
    if(request.method==='OPTIONS'){status=204;body=null;}
    else if(url.pathname==='/auth/v1/recover'&&request.method==='POST'){
     recoveryRequests++;
     const payload=JSON.parse(request.postData??'{}');
     validRecovery=payload.email==='synthetic-owner@example.invalid'&&payload.code_challenge_method==='s256'&&typeof payload.code_challenge==='string'&&payload.code_challenge.length>=43&&url.searchParams.get('redirect_to')===origin+'/';
     status=200;body={};
    }
    await send('Fetch.fulfillRequest',{requestId,responseCode:status,responseHeaders:headers,body:body===null?'':Buffer.from(JSON.stringify(body)).toString('base64')});
   })().catch(()=>{problems.push('Synthetic request interception failure');});
  }
 });
 await send('Runtime.enable');await send('Page.enable');await send('Log.enable');
 await send('Fetch.enable',{patterns:[{urlPattern:api+'/*',requestStage:'Request'}]});
 await send('Emulation.setDeviceMetricsOverride',{width:393,height:852,deviceScaleFactor:2,mobile:true});
 await send('Page.navigate',{url:origin+'/'});
 async function evaluate(expression){const r=await send('Runtime.evaluate',{expression,returnByValue:true});if(r.exceptionDetails)throw Error('DOM evaluation failed');return r.result.value;}
 async function until(expression){for(let i=0;i<60;i++){try{const r=await evaluate(expression);if(r)return r;}catch{}await delay(250);}const s=await evaluate("document.getElementById('status')?.textContent??'No status'");throw Error('Browser condition failed: '+s+'; '+problems.join('; '));}
 await until("document.getElementById('login')&&!document.getElementById('login').hidden");
 await until("document.getElementById('status').textContent.includes('verified email')");
 await evaluate("document.getElementById('email').value='synthetic-owner@example.invalid';document.getElementById('recover').click();true");
 await until("document.getElementById('status').textContent.includes('recovery email will arrive')");
 assert.equal(recoveryRequests,1);assert.equal(validRecovery,true,'PKCE recovery request must use exact redirect and challenge');
 assert.deepEqual(problems,[]);
 console.log('Mobile Chromium recovery button, SDK PKCE and exact callback request: PASS (synthetic only; no mail sent)');
}finally{ws?.close();chrome.kill();await delay(250);await rm(profile,{recursive:true,force:true}).catch(()=>{});}
