import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {dispatchWhatsappOutboundMessage,flushWhatsappStateSync,setWhatsappStorePathForTest} from '../src/services/whatsapp-service.ts';
import {DEFAULT_WHATSAPP_PHONE_NUMBER_ID} from '../src/lib/whatsapp.ts';

test('Legacy transport does not retry ambiguous HTTP or network outcomes and never returns false acceptance',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'pbos-wa-outbound-fixture-'));
 setWhatsappStorePathForTest(join(dir,'state.json'));
 const params={restaurantId:271,ownerUid:'fixture-owner',phoneNumberId:DEFAULT_WHATSAPP_PHONE_NUMBER_ID,
  accessToken:randomBytes(32).toString('hex'),recipientPhone:'919876543210',mode:'template' as const,templateName:'fixture',languageCode:'en_US'};
 try{
  const cases=[
   {fetcher:async()=>{throw Error('Synthetic network interruption');},code:'META_CLOUD_API_UNCERTAIN'},
   {fetcher:async()=>new Response('{}',{status:503}),code:'META_CLOUD_API_UNCERTAIN'},
   {fetcher:async()=>new Response('{}',{status:200}),code:'META_CLOUD_API_UNCERTAIN'},
   {fetcher:async()=>new Response(JSON.stringify({error:{code:4,message:'Rate limited'}}),{status:429}),code:'META_CLOUD_API_ERROR'},
  ];
  for(const [i,fixture] of cases.entries()){
   let attempts=0;
   await assert.rejects(dispatchWhatsappOutboundMessage({...params,idempotencyKey:'fixture-'+i,fetchImpl:(async()=>{attempts++;return fixture.fetcher();}) as typeof fetch}),{code:fixture.code});
   assert.equal(attempts,1);
  }
  let accepted=0;
  const fetchImpl=(async()=>{accepted++;return new Response(JSON.stringify({messages:[{id:'wamid.fixture-accepted'}]}),{status:200});}) as typeof fetch;
  const first=await dispatchWhatsappOutboundMessage({...params,idempotencyKey:'fixture-accepted',fetchImpl});
  assert.equal(first.sent,true);
  const replay=await dispatchWhatsappOutboundMessage({...params,idempotencyKey:'fixture-accepted',fetchImpl});
  assert.equal(replay.deduplicated,true);assert.equal(accepted,1);
  await assert.rejects(dispatchWhatsappOutboundMessage({...params,recipientPhone:'919812345678',idempotencyKey:'fixture-accepted',fetchImpl}),{code:'OUTBOUND_IDENTITY_CONFLICT'});
  await assert.rejects(dispatchWhatsappOutboundMessage({...params,ownerUid:'other-fixture-owner',idempotencyKey:'fixture-accepted',fetchImpl}),{code:'OUTBOUND_IDENTITY_CONFLICT'});
  assert.equal(accepted,1);
 }finally{flushWhatsappStateSync();setWhatsappStorePathForTest(null);rmSync(dir,{recursive:true,force:true});}
});
