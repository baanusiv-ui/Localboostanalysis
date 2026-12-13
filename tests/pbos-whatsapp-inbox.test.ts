import test from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryPbosAdapter, InMemoryPbosBackingStore } from '../src/services/pbos-firestore-store.ts';
import { PBOS_WHATSAPP_INBOX, extractPbosWhatsappEvents, stagePbosWhatsappEvents, claimPbosWhatsappAutoReply } from '../src/services/pbos-whatsapp-inbox.ts';

const binding = { restaurantId: 7, organisationId: 12, phoneNumberId: '111222333', wabaId: '444555666' };
const message = { id: 'wamid.synthetic-inbox', from: '15550000001', type: 'text', text: { body: 'Synthetic test' } };
const status = { id: 'wamid.synthetic-outbound', status: 'delivered', recipient_id: '15550000001' };
function envelope(value: Record<string, any>, phone = binding.phoneNumberId, waba = binding.wabaId) {
  return { object: 'whatsapp_business_account', entry: [{ id: waba, changes: [{ field: 'messages',
    value: { metadata: { phone_number_id: phone }, ...value } }] }] };
}

test('PBOS event staging deduplicates regrouped message and status batches across adapter instances', async () => {
  const backing = new InMemoryPbosBackingStore();
  const first = createInMemoryPbosAdapter(backing);
  const events = extractPbosWhatsappEvents(binding, envelope({ messages: [message], statuses: [status] }));
  assert.equal(events.length, 2);
  assert.deepEqual(await stagePbosWhatsappEvents(first, events), { created: 2, duplicates: 0 });
  const restarted = createInMemoryPbosAdapter(backing);
  const replay = extractPbosWhatsappEvents(binding, envelope({ messages: [{ ...message, text: { body: 'Changed replay' } }] }));
  assert.deepEqual(await stagePbosWhatsappEvents(restarted, replay), { created: 0, duplicates: 1 });
  const stored = await restarted.getDoc<any>(PBOS_WHATSAPP_INBOX, replay[0].id);
  assert.equal(stored.payload.entry[0].changes[0].value.messages[0].text.body, 'Synthetic test');
  const read = extractPbosWhatsappEvents(binding, envelope({ statuses: [{ ...status, status: 'read' }] }));
  assert.notEqual(events[1].id, read[0].id);
  assert.deepEqual(await stagePbosWhatsappEvents(restarted, read), { created: 1, duplicates: 0 });
});

test('PBOS inbox rejects foreign and mixed identities and missing provider IDs', () => {
  assert.throws(() => extractPbosWhatsappEvents(binding, envelope({ messages: [message] }, '999111')));
  assert.throws(() => extractPbosWhatsappEvents(binding, envelope({ messages: [message] }, binding.phoneNumberId, '999222')));
  const mixed = envelope({ messages: [message] });
  mixed.entry.push(...envelope({ messages: [message] }, '999333').entry);
  assert.throws(() => extractPbosWhatsappEvents(binding, mixed));
  assert.throws(() => extractPbosWhatsappEvents(binding, envelope({ messages: [{ ...message, id: '' }] })));
  const a = extractPbosWhatsappEvents(binding, envelope({ messages: [message] }))[0];
  const b = extractPbosWhatsappEvents({ ...binding, restaurantId: 8 }, envelope({ messages: [message] }))[0];
  assert.notEqual(a.id, b.id);
});

test('concurrent duplicate ingestion and reply claims have one winner', async () => {
  const backing = new InMemoryPbosBackingStore();
  const a = createInMemoryPbosAdapter(backing);
  const b = createInMemoryPbosAdapter(backing);
  const events = extractPbosWhatsappEvents(binding, envelope({ messages: [message] }));
  const staged = await Promise.all([stagePbosWhatsappEvents(a, events), stagePbosWhatsappEvents(b, events)]);
  assert.equal(staged.reduce((n, item) => n + item.created, 0), 1);
  const claims = await Promise.all([claimPbosWhatsappAutoReply(a, events[0]), claimPbosWhatsappAutoReply(b, events[0])]);
  assert.equal(claims.filter(Boolean).length, 1);
  assert.equal(await claimPbosWhatsappAutoReply(createInMemoryPbosAdapter(backing), events[0]), false);
});
