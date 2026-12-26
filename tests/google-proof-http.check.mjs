import test from 'node:test';
import assert from 'node:assert/strict';
import {createPbosGoogleProofHandlers} from '../supabase-runtime/google-proof-http.mjs';
const origin='https://pbos.example.com';
const stamp=1800000000;
function fixture({enabled=true,fail=false,allow=true}={}){
 const issued=[],exchanges=[];
 const handlers=createPbosGoogleProofHandlers({origin,enabled,now:()=>stamp,store:{issue:async c=>{if(fail)throw Error('private diagnostic');issued.push(c);}},exchange:async input=>{exchanges.push(input);return allow?{ok:true,accessToken:'fixture-access',refreshToken:'fixture-refresh',extra:'private'}:{ok:false};}});
 const call=async(name,body={},patch={})=>{
  const headers={},out={headers,status:0,body:null};
  const req={method:'POST',headers:{origin,'content-type':'application/json','sec-fetch-site':'same-origin'},body,...patch};
  await handlers[name](req,{setHeader:(k,v)=>headers[k]=v,status(code){out.status=code;return this;},json(value){out.body=value;}});
  return out;
 };
 return {call,issued,exchanges};
}
test('disabled routes never create challenges or expose tokens',async()=>{const f=fixture({enabled:false});assert.equal((await f.call('challenge')).status,404);assert.equal(f.issued.length,0);});
test('challenge exposes only public nonce fields and binds secure host cookie',async()=>{
 const f=fixture();const r=await f.call('challenge');assert.equal(r.status,200);
 assert.deepEqual(Object.keys(r.body).sort(),['expiresAt','id','nonce']);
 assert.equal(r.body.nonce,f.issued[0].nonce);assert.equal(r.headers['Cache-Control'],'no-store');
 const c=r.headers['Set-Cookie'];for(const flag of ['Secure','HttpOnly','SameSite=Strict','Path=/','Max-Age=300'])assert.ok(c.includes(flag));assert.ok(c.startsWith('__Host-pbos_google_proof='));
 assert.ok(!JSON.stringify(r.body).includes(f.issued[0].rawNonce));
});
test('cross-origin requests, non-JSON and unexpected challenge payloads denied',async()=>{
 const f=fixture();for(const patch of [{method:'GET'},{headers:{origin:'https://other.invalid','content-type':'application/json'}},{headers:{origin,'content-type':'text/plain'}},{headers:{origin,'content-type':'application/json','sec-fetch-site':'cross-site'}}])assert.equal((await f.call('challenge',{},patch)).status,403);
 assert.equal((await f.call('challenge',{unexpected:true})).status,400);assert.equal(f.issued.length,0);
});
test('exchange requires single browser cookie and clears it before returning only session tokens',async()=>{
 const f=fixture();const c=await f.call('challenge');const pair=c.headers['Set-Cookie'].split(';')[0];
 const payload={id:c.body.id,credential:'header.payload.signature'};
 const headers={origin,'content-type':'application/json','sec-fetch-site':'same-origin'};
 assert.equal((await f.call('verify',payload,{headers})).status,400);
 assert.equal((await f.call('verify',payload,{headers:{...headers,cookie:pair+'; '+pair}})).status,400);
 assert.equal((await f.call('verify',{...payload,userId:'untrusted'},{headers:{...headers,cookie:pair}})).status,400);
 assert.equal(f.exchanges.length,0);
 const r=await f.call('verify',payload,{headers:{...headers,cookie:pair}});assert.equal(r.status,200);
 assert.deepEqual(r.body,{ok:true,accessToken:'fixture-access',refreshToken:'fixture-refresh'});
 assert.ok(r.headers['Set-Cookie'].includes('Max-Age=0'));assert.equal(f.exchanges[0].browserSecret,pair.split('=')[1]);
});
test('failed exchange clears cookie without tokens; internal error details never leave route',async()=>{
 const f=fixture({allow:false});const c=await f.call('challenge');const r=await f.call('verify',{id:c.body.id,credential:'header.payload.signature'},{headers:{origin,'content-type':'application/json',cookie:c.headers['Set-Cookie'].split(';')[0]}});
 assert.equal(r.status,401);assert.deepEqual(r.body,{ok:false});assert.ok(r.headers['Set-Cookie'].includes('Max-Age=0'));
 const error=await fixture({fail:true}).call('challenge');assert.equal(error.status,503);assert.deepEqual(error.body,{ok:false});
});
test('bounded challenge rate prevents unbounded broker issuance in one process',async()=>{const f=fixture();for(let i=0;i<60;i++)assert.equal((await f.call('challenge')).status,200);assert.equal((await f.call('challenge')).status,429);assert.equal(f.issued.length,60);});
