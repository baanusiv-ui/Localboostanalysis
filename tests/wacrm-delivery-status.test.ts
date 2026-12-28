import assert from 'node:assert/strict';
import {test} from 'node:test';
import {canAdvanceWhatsappDelivery,mergeWhatsappDelivery} from '../src/lib/wacrm-delivery-status.ts';
import {shouldApplyPbosDeliveryStatus} from '../src/services/pbos-whatsapp-inbox-worker.ts';
test('WACRM-adapted status progression never downgrades, retries or updates inbound records',()=>{
 for(const fn of [canAdvanceWhatsappDelivery,shouldApplyPbosDeliveryStatus]){
  assert.equal(fn('sandbox_queued','sent'),true);
  assert.equal(fn('sent','delivered'),true);
  assert.equal(fn('sent','read'),true);
  assert.equal(fn('sent','failed'),true);
  assert.equal(fn('read','failed'),false);
  assert.equal(fn('delivered','failed'),false);
  assert.equal(fn('read','sent'),false);
  assert.equal(fn('read','read'),false);
  assert.equal(fn('failed','sent'),false);
  assert.equal(fn('failed','delivered'),false);
  assert.equal(fn('received','read'),false);
  assert.equal(fn('received','failed'),false);
  assert.equal(fn('read','toString'),false);
  assert.equal(fn('unknown','read'),false);
 }
});
test('Conflicting replicas preserve actual delivery/read evidence, not stale failure',()=>{
 assert.equal(mergeWhatsappDelivery('read','failed'),'read');
 assert.equal(mergeWhatsappDelivery('failed','delivered'),'delivered');
 assert.equal(mergeWhatsappDelivery('sent','failed'),'failed');
 assert.equal(mergeWhatsappDelivery('received','sent'),'received');
});
