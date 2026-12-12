import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac,randomUUID} from 'node:crypto';
import {signedPosExportRequest,probePosExport} from '../src/services/pos-signed-export.ts';

const origin='https://pos.example.test';
const secret='synthetic-probe-fixture';
test('signs the exact POS export contract and never forwards a raw key',()=>{
  const nonce=randomUUID(), timestamp=1797000000;
  const {url,headers}=signedPosExportRequest(origin,secret,'sales',timestamp,nonce);
  assert.equal(url,origin+'/api/v1/intelligence-export/sales');
  const expected=createHmac('sha256',secret).update([timestamp,nonce,'pbos-pos-export-v1','paanagam-cafe:valayapatty-namakkal','GET','/api/v1/intelligence-export/sales',createHash('sha256').update('').digest('hex')].join('.')).digest('hex');
  assert.equal(headers['x-signature'],expected);
  assert.equal(Object.values(headers).includes(secret),false);
  assert.throws(()=>signedPosExportRequest('http://pos.example.test',secret,'sales'));
  assert.throws(()=>signedPosExportRequest(origin+'/wrong',secret,'sales'));
});
const identity={status:'ok',service:'paanagam-ai-pos',orgId:'paanagam-cafe',outletId:'valayapatty-namakkal',currency:'INR',monetaryUnit:'integer_paise',timezone:'Asia/Kolkata',readOnly:true,exportContractVersion:1,authentication:{scheme:'HMAC-SHA256',keyId:'pbos-pos-export-v1',timestampToleranceSeconds:300,replayProtection:'instance_local'},salesExport:{status:'unavailable',authoritative:false},inventoryExport:{status:'unavailable',authoritative:false}};
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
test('verified handshake does not turn a 503 dataset into a successful sync',async()=>{
  const seen:string[]=[];
  const request:typeof fetch=async (input,init)=>{
    const url=String(input);
    assert.equal(init?.redirect,'error');
    assert.equal(init?.method,'GET');
    seen.push(new Headers(init?.headers).get('x-nonce')!);
    if(url.endsWith('/handshake'))return json(identity);
    return json({status:'unavailable',dataset:url.split('/').at(-1)},503);
  };
  const result=await probePosExport(origin,secret,request);
  assert.deepEqual(result,{handshakeVerified:true,handshakeHttpStatus:200,salesHttpStatus:503,inventoryHttpStatus:503,salesUnavailableVerified:true,inventoryUnavailableVerified:true,replayProtection:'instance_local',authoritativeExportsVerified:false});
  assert.equal(new Set(seen).size,3);
});
test('wrong outlet, mutable contract or wrong authentication cannot be accepted',async()=>{
  for(const wrong of [{...identity,outletId:'wrong'},{...identity,readOnly:false},{...identity,exportContractVersion:2},{...identity,authentication:{...identity.authentication,keyId:'wrong'}}]){
    let calls=0;
    const request:typeof fetch=async()=>{calls++;return json(wrong);};
    await assert.rejects(probePosExport(origin,secret,request),/Unexpected POS export identity/);
    assert.equal(calls,1);
  }
});
test('preserves peer HTTP evidence when one dataset fails in transport',async()=>{
  let cancelled=false;
  const request:typeof fetch=async(input)=>{
    const url=String(input);
    if(url.endsWith('/handshake'))return json(identity);
    if(url.endsWith('/sales'))throw new TypeError('synthetic network failure');
    return new Response(new ReadableStream({cancel(){cancelled=true;}}),{status:200});
  };
  const result=await probePosExport(origin,secret,request);
  assert.equal(result.handshakeVerified,true);
  assert.equal(result.salesHttpStatus,null);
  assert.equal(result.inventoryHttpStatus,200);
  assert.equal(result.authoritativeExportsVerified,false);
  assert.equal(cancelled,true);
});
test('rejects non-success or cacheable handshake before dataset requests',async()=>{
  for(const status of [401,200]){
    let requests=0, cancelled=false;
    const request:typeof fetch=async()=>{
      requests++;
      return new Response(new ReadableStream({cancel(){cancelled=true;}}),{status});
    };
    const result=await probePosExport(origin,secret,request);
    assert.equal(result.handshakeVerified,false);
    assert.equal(result.handshakeHttpStatus,status);
    assert.equal(result.salesHttpStatus,null);
    assert.equal(result.inventoryHttpStatus,null);
    assert.equal(requests,1);
    assert.equal(cancelled,true);
  }
});
test('unexpected 200 responses and wrong unavailable body never certify data',async()=>{
  const request:typeof fetch=async(input)=>{
    const url=String(input);
    if(url.endsWith('/handshake'))return json(identity);
    if(url.endsWith('/sales'))return json({status:'ok',records:[]});
    return json({status:'unavailable',dataset:'sales'},503);
  };
  const result=await probePosExport(origin,secret,request);
  assert.equal(result.salesHttpStatus,200);
  assert.equal(result.inventoryHttpStatus,503);
  assert.equal(result.salesUnavailableVerified,false);
  assert.equal(result.inventoryUnavailableVerified,false);
  assert.equal(result.authoritativeExportsVerified,false);
});
test('rejects oversized handshake response before dataset requests',async()=>{
  let calls=0;
  const request:typeof fetch=async()=>{calls++;return json({...identity,padding:'x'.repeat(65537)});};
  await assert.rejects(probePosExport(origin,secret,request),/too large/);
  assert.equal(calls,1);
});

test('reported shared replay mode remains diagnostic evidence, not authoritative clearance',async()=>{
  for(const [mode,expected] of [['firestore_atomic','firestore_atomic'],['unknown','unverified']]){
    const request:typeof fetch=async(input)=>{
      const url=String(input);
      if(url.endsWith('/handshake'))return json({...identity,authentication:{...identity.authentication,replayProtection:mode}});
      return json({status:'unavailable',dataset:url.split('/').at(-1)},503);
    };
    const result=await probePosExport(origin,secret,request);
    assert.equal(result.replayProtection,expected);
    assert.equal(result.handshakeVerified,true);
    assert.equal(result.authoritativeExportsVerified,false);
  }
});
