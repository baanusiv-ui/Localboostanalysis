import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {OAuth2Client} from 'google-auth-library';
import {createPbosGoogleSignatureVerifier} from '../supabase-runtime/google-signature-verifier.mjs';
const audience='493884122884-qct9k9017v9oo6nc728bl7bivinpepoh.apps.googleusercontent.com';
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const other=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey;
const client=new OAuth2Client();
// Offline fixture: replace only certificate retrieval, not signature validation.
client.getFederatedSignonCertsAsync=async()=>({certs:{fixture:publicKey.export({type:'spki',format:'pem'})},format:'PEM'});
const now=Math.floor(Date.now()/1000);
const payload={iss:'https://accounts.google.com',aud:audience,sub:'12345678901234567890',email:'paanagamvpt@gmail.com',email_verified:true,nonce:'a'.repeat(64),iat:now-1,exp:now+600};
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
function token(p=payload,key=privateKey){const data=encode({alg:'RS256',kid:'fixture',typ:'JWT'})+'.'+encode(p);return data+'.'+sign('RSA-SHA256',Buffer.from(data),key).toString('base64url');}
const verifier=createPbosGoogleSignatureVerifier({client,now:()=>now});
const verify=(idToken,requested=audience)=>verifier.verifyIdToken({idToken,audience:requested});
test('official Google library validates fixture signature and preserves verified nonce',async()=>{const ticket=await verify(token());assert.equal(ticket.getPayload().nonce,payload.nonce);assert.equal(ticket.getPayload().sub,payload.sub);});
test('invalid signature and malformed credential rejected',async()=>{for(const value of [token(payload,other),'not-a-jwt'])await assert.rejects(verify(value),/credential rejected/);});
test('other audience, issuer, account, unverified email, expiry and missing nonce rejected',async()=>{
 for(const changes of [{aud:'other'},{iss:'https://other.invalid'},{email:'other@example.com'},{email_verified:false},{exp:now-600,iat:now-1200},{nonce:undefined},{azp:'other'}])await assert.rejects(verify(token({...payload,...changes})),/credential rejected/);
 await assert.rejects(verify(token(),'other'),/credential rejected/);
});
test('verification network/library errors fail closed without internal diagnostics',async()=>{const v=createPbosGoogleSignatureVerifier({client:{verifyIdToken:async()=>{throw Error('private diagnostic');}}});await assert.rejects(v.verifyIdToken({idToken:token(),audience}),{message:'Google credential rejected'});});
