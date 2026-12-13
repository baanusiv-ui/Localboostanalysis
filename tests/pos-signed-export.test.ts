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
test('verified handshake does not turn a 503 dataset into a successful sync',async()=>{
  const seen:string[]=[];
  const request:typeof fetch=async (input,init)=>{
    const url=String(input);
    assert.equal(init?.redirect,'error');
    assert.equal(init?.method,'GET');
    seen.push(new Headers(init?.headers).get('x-nonce')!);
    if(url.endsWith('/handshake'))return Response.json({status:'ok',service:'paanagam-ai-pos',orgId:'paanagam-cafe',outletId:'valayapatty-namakkal',currency:'INR',monetaryUnit:'integer_paise',timezone:'Asia/Kolkata'});
    return Response.json({status:'unavailable'},{status:503});
  };
  assert.deepEqual(await probePosExport(origin,secret,request),{handshakeVerified:true,handshakeHttpStatus:200,salesHttpStatus:503,inventoryHttpStatus:503});
  assert.equal(new Set(seen).size,3);
});
test('wrong outlet cannot be accepted',async()=>{
  const request:typeof fetch=async()=>Response.json({status:'ok',service:'paanagam-ai-pos',outletId:'wrong'});
  await assert.rejects(probePosExport(origin,secret,request),/Unexpected POS export identity/);
});

test('preserves peer HTTP evidence when one dataset fails in transport',async()=>{
  let cancelled=false;
  const request:typeof fetch=async(input)=>{
    const url=String(input);
    if(url.endsWith('/handshake'))return Response.json({status:'ok',service:'paanagam-ai-pos',orgId:'paanagam-cafe',outletId:'valayapatty-namakkal',currency:'INR',monetaryUnit:'integer_paise',timezone:'Asia/Kolkata'});
    if(url.endsWith('/sales'))throw new TypeError('synthetic network failure');
    return new Response(new ReadableStream({cancel(){cancelled=true;}}),{status:200});
  };
  assert.deepEqual(await probePosExport(origin,secret,request),{handshakeVerified:true,handshakeHttpStatus:200,salesHttpStatus:null,inventoryHttpStatus:200});
  assert.equal(cancelled,true);
});
test('rejects a non-success handshake without requesting datasets and releases its body',async()=>{
  let requests=0, cancelled=false;
  const request:typeof fetch=async()=>{
    requests++;
    return new Response(new ReadableStream({cancel(){cancelled=true;}}),{status:401});
  };
  assert.deepEqual(await probePosExport(origin,secret,request),{handshakeVerified:false,handshakeHttpStatus:401,salesHttpStatus:null,inventoryHttpStatus:null});
  assert.equal(requests,1);
  assert.equal(cancelled,true);
});
