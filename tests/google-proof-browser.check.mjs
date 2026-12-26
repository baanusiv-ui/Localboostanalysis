import test from 'node:test';
import assert from 'node:assert/strict';
import {requestGoogleProofChallenge,completeGoogleProofSignIn} from '../supabase-runtime/google-proof-browser.mjs';
const now=1800000000,challenge={id:'a'.repeat(64),nonce:'b'.repeat(64),expiresAt:now+300};
const credential='header.payload.signature',accessToken='access.payload.signature',refreshToken='fixture-refresh';
function fixture({response={ok:true,accessToken,refreshToken},sessionError=false,status=200}={}){
 const calls=[],sessions=[];
 return {calls,sessions,fetchImpl:async(path,options)=>{calls.push({path,...options,body:JSON.parse(options.body)});return new Response(JSON.stringify(response),{status});},client:{auth:{setSession:async value=>{sessions.push(value);return sessionError?{error:new Error('private')}:{data:{session:{}}};}}}};
}
test('browser obtains only public challenge over same-origin POST',async()=>{
 const f=fixture({response:{...challenge,rawNonce:'not used'}});
 assert.deepEqual(await requestGoogleProofChallenge({fetchImpl:f.fetchImpl,now}),challenge);
 assert.equal(f.calls[0].path,'/api/candidate/google-proof/challenge');assert.deepEqual(f.calls[0].body,{});assert.equal(f.calls[0].credentials,'same-origin');assert.equal(f.calls[0].redirect,'error');
});
test('browser sends exact challenge and credential and uses server-issued session only',async()=>{
 const f=fixture();
 await completeGoogleProofSignIn({...f,challenge,credential,now});
 assert.equal(f.calls[0].path,'/api/candidate/google-proof/verify');assert.deepEqual(f.calls[0].body,{id:challenge.id,credential});
 assert.deepEqual(f.sessions,[{access_token:accessToken,refresh_token:refreshToken}]);
});
test('expired or malformed challenges and aborted requests cannot exchange',async()=>{
 const f=fixture();const abort=new AbortController();abort.abort();
 for(const patch of [{challenge:{...challenge,expiresAt:now}},{credential:'invalid'},{signal:abort.signal}])await assert.rejects(completeGoogleProofSignIn({...f,challenge,credential,now,...patch}),/Google proof sign-in failed/);
 assert.equal(f.calls.length,0);
});
test('denied proof and missing credentials never install a session',async()=>{
 for(const options of [{status:401},{response:{ok:false}},{response:{ok:true,accessToken:'invalid',refreshToken}}]){const f=fixture(options);await assert.rejects(completeGoogleProofSignIn({...f,challenge,credential,now}),/Google proof sign-in failed/);assert.equal(f.sessions.length,0);}
 const f=fixture({sessionError:true});await assert.rejects(completeGoogleProofSignIn({...f,challenge,credential,now}),{message:'Google proof sign-in failed'});
});
test('invalid or expired server challenge rejected',async()=>{for(const response of [{...challenge,nonce:'wrong'},{...challenge,expiresAt:now},{...challenge,expiresAt:now+600}])await assert.rejects(requestGoogleProofChallenge({fetchImpl:fixture({response}).fetchImpl,now}),/Google proof sign-in failed/);});
