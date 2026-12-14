import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, getDocs, collection, updateDoc, deleteDoc } from 'firebase/firestore';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

// Refuse to run unless pointed at the exact local emulator. No production fallback.
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8085') throw new Error('Run npm run test:emulator; production access is forbidden.');
const projectId = 'demo-pbos-parity';
let env: RulesTestEnvironment;
const app = initializeApp({ projectId }, 'pbos-emulator-tests');
const db = getFirestore(app);
const { createFirestoreAdminPbosAdapter, createInMemoryPbosAdapter, PBOS_FIRESTORE_COLLECTIONS: C } = await import('../../src/services/pbos-firestore-store.ts');
const { recordBillAndRunWorkflows, getPbosOperationalState, confirmBillPayment } = await import('../../src/services/pbos-internal-workflows.ts');
const adapter = createFirestoreAdminPbosAdapter(db);

before(async () => {
  env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port: 8085, rules: fs.readFileSync('firestore.rules', 'utf8') } });
  await env.clearFirestore();
  const fixture = createInMemoryPbosAdapter();
  await getPbosOperationalState('valayapatty-main', { adapter: fixture });
  for (const col of [C.menuCatalog, C.inventory, C.recipes]) {
    for (const row of await fixture.queryDocs(col)) await adapter.setDoc(col, row.id, row.data);
  }
});
after(async () => { await env?.cleanup(); await deleteApp(app); });

test('rules reject anonymous, unverified, staff, email-only, and owner direct canonical access plus client role self-escalation', async () => {
  for (const context of [env.unauthenticatedContext(),
    env.authenticatedContext('unverified', { email: 'owner@example.test', email_verified: false, pbos_role: 'owner' }),
    env.authenticatedContext('email-only', { email: 'owner@example.test', email_verified: true }),
    env.authenticatedContext('cashier', { email: 'cashier@example.test', email_verified: true, pbos_role: 'cashier' }),
    env.authenticatedContext('owner', { email: 'owner@example.test', email_verified: true, pbos_role: 'owner' })]) {
    const client = context.firestore();
    await assertFails(getDoc(doc(client, C.bills, 'BILL-private')));
    await assertFails(getDocs(collection(client, C.inventory)));
    await assertFails(setDoc(doc(client, C.bills, 'BILL-forged'), { outletId: 'other', paymentStatus: 'confirmed' }));
    await assertFails(setDoc(doc(client, C.idempotency, 'forged'), { outletId: 'other', idempotencyKey: 'forged' }));
    await assertFails(getDoc(doc(client, C.journalEntries, 'private-ledger')));
    await assertFails(getDoc(doc(client, C.receiptIntents, 'private-recipient')));
  }

  // Non-owner cannot self-escalate role on /users/{uid} or read another restaurant
  const attacker = env.authenticatedContext('attacker', { email: 'attacker@example.test', email_verified: true });
  const attackerDb = attacker.firestore();
  await assertFails(setDoc(doc(attackerDb, 'users', 'attacker'), {
    uid: 'attacker',
    email: 'attacker@example.test',
    name: 'Attacker',
    role: 'owner',
    createdAt: new Date().toISOString(),
  }));
  await assertFails(getDoc(doc(attackerDb, 'restaurants', '1')));
});

test('actual Firestore billing commits inventory, bill, analytics and loyalty with reads before writes', async () => {
  const args = { adapter, outletId: 'valayapatty-main', paymentMode: 'cash' as const,
    paymentStatus: 'confirmed' as const, whatsappOptIn: false, customerPhone: '+919000000000',
    items: [{ sku: 'PG-001', qty: 1 }], idempotencyKey: 'emulator-commit' };
  const result = await recordBillAndRunWorkflows(args);
  assert.equal((await adapter.getDoc(C.bills, result.bill.billId))?.paymentStatus, 'confirmed');
  assert.equal((await adapter.getDoc(C.idempotency, args.idempotencyKey))?.entityId, result.bill.billId);
  assert.ok((await adapter.getDoc(C.analytics, args.outletId))?.confirmedRevenueInr > 0);
  assert.equal((await adapter.queryDocs(C.loyaltyCustomers)).length, 1);
  const dup = await recordBillAndRunWorkflows(args);
  assert.equal(dup.duplicate, true); assert.equal(dup.bill.billId, result.bill.billId);
});

test('real Firestore concurrent requests deduplicate and pending confirmation succeeds once', async () => {
  const args = { adapter, outletId: 'valayapatty-main', paymentMode: 'cash' as const,
    paymentStatus: 'pending' as const, whatsappOptIn: false,
    items: [{ sku: 'PG-002', qty: 1 }], idempotencyKey: 'emulator-concurrent' };
  const results = await Promise.all([recordBillAndRunWorkflows(args), recordBillAndRunWorkflows(args)]);
  assert.equal(results.filter((r) => !r.duplicate).length, 1);
  const billId = results[0].bill.billId;
  const confirmations = await Promise.all([confirmBillPayment({ adapter, billId }), confirmBillPayment({ adapter, billId })]);
  assert.equal(confirmations.every((r) => r.bill.paymentStatus === 'confirmed'), true);
  assert.equal((await adapter.queryDocs(C.bills)).length, 2);
});

test('aborted Firestore transaction persists no staged write', async () => {
  await assert.rejects(adapter.runTransaction(async (tx) => {
    tx.set(C.bills, 'BILL-rollback', { outletId: 'valayapatty-main' });
    await tx.get(C.bills, 'BILL-rollback');
    throw new Error('injected failure');
  }));
  assert.equal(await adapter.getDoc(C.bills, 'BILL-rollback'), null);
});

test('WhatsApp rules preserve immutable message evidence, permit operational receipts and prevent owner/foreign deletion',async()=>{
  const uid='message-owner';const restaurantId='999901';
  await db.doc(`restaurants/${restaurantId}`).set({id:Number(restaurantId),ownerUid:uid});
  const client=env.authenticatedContext(uid,{email:'psivakumar1974@gmail.com',email_verified:true}).firestore();
  const ref=doc(client,`restaurants/${restaurantId}/whatsappMessages/1001`);
  const row={id:1001,restaurantId:Number(restaurantId),ownerUid:uid,customerPhone:'919990000001',customerName:'Controlled fixture',direction:'outbound',messageType:'text',body:'Immutable fixture message',status:'sent',wamid:'wamid.fixture.original',createdAt:'2026-01-01T00:00:00Z'};
  await assertSucceeds(setDoc(ref,row));
  await assertSucceeds(updateDoc(ref,{status:'delivered',statusUpdatedAt:'2026-01-01T00:01:00Z'}));
  await assertSucceeds(updateDoc(ref,{readByOperator:true}));
  for(const patch of [{body:'Altered'},{customerPhone:'919990000002'},{ownerUid:'foreign-owner'},{restaurantId:999902},{id:1002},{wamid:'wamid.altered'},{direction:'inbound'},{createdAt:'2026-01-02T00:00:00Z'}])await assertFails(updateDoc(ref,patch));
  await assertFails(deleteDoc(ref));
  const foreign=env.authenticatedContext('foreign-owner',{email:'psivakumar1974@gmail.com',email_verified:true}).firestore();
  await assertFails(updateDoc(doc(foreign,ref.path),{status:'read'}));await assertFails(deleteDoc(doc(foreign,ref.path)));
  const stored=await getDoc(ref);assert.equal(stored.data()?.body,row.body);assert.equal(stored.data()?.wamid,row.wamid);assert.equal(stored.data()?.status,'delivered');
});


test('marketing and procurement collections deny direct client access while Admin API persistence remains available', async () => {
  const collections = [C.marketingSkills, C.skillVersions, C.skillExecutions, C.brandKnowledge, C.marketingContent, C.contentCalendar, C.marketingCampaigns, C.creativeAssets, C.marketingApprovals, C.automationJobs, C.automationRuns, C.marketingOutbox, C.deliveryEvents, C.marketingMetrics, C.competitorSnapshots, C.sentimentInsights, C.loyaltyRecommendations, C.seoGeoReports, C.marketingAuditLogs, C.integrationStatus, C.aiUsage, C.procurementAlerts];
  const contexts = [env.unauthenticatedContext(), env.authenticatedContext('marketing-staff', { email: 'marketing@example.test', email_verified: true }), env.authenticatedContext('owner', { email: 'psivakumar1974@gmail.com', email_verified: true })];
  for (const col of collections) {
    const id = 'server-owned-regression-fixture';
    await adapter.setDoc(col, id, { outletId: 'valayapatty-main', status: 'draft' });
    try {
      for (const ctx of contexts) {
        const client = ctx.firestore();
        const ref = doc(client, col, id);
        await assertFails(getDoc(ref));
        await assertFails(setDoc(doc(client, col, 'forged-record'), { outletId: 'other', status: 'approved' }));
        await assertFails(updateDoc(ref, { status: 'approved' }));
        await assertFails(deleteDoc(ref));
      }
      assert.equal((await adapter.getDoc(col, id))?.status, 'draft');
    } finally { await adapter.deleteDoc(col, id); }
  }
});


test('PBOS WhatsApp durable inbox projects once without browser identity; clients cannot read private events', async () => {
  const { PBOS_WHATSAPP_INBOX, extractPbosWhatsappEvents, stagePbosWhatsappEvents } = await import('../../src/services/pbos-whatsapp-inbox.ts');
  const { projectPbosWhatsappEvent } = await import('../../src/services/pbos-whatsapp-inbox-worker.ts');
  const binding = { restaurantId: 9071, organisationId: 9072, phoneNumberId: '111222333', wabaId: '444555666' };
  const restaurant = db.collection('restaurants').doc(String(binding.restaurantId));
  await restaurant.set({ ownerUid: 'whatsapp-test-owner', organisationId: binding.organisationId });
  const envelope = (value: Record<string, any>) => ({ object: 'whatsapp_business_account', entry: [{
    id: binding.wabaId, changes: [{ field: 'messages', value: { metadata: { phone_number_id: binding.phoneNumberId }, ...value } }]
  }] });
  const event = extractPbosWhatsappEvents(binding, envelope({ messages: [{
    id: 'wamid.synthetic-worker', from: '15550000001', type: 'text', text: { body: 'Test inbox projection' }, timestamp: '1700000000'
  }] }))[0];
  await stagePbosWhatsappEvents(adapter, [event]);
  const results = await Promise.all([projectPbosWhatsappEvent(db, binding, event.id), projectPbosWhatsappEvent(db, binding, event.id)]);
  assert.equal(results.filter(x => x === 'projected').length, 1);
  assert.equal((await restaurant.collection('whatsappMessages').where('wamid', '==', event.providerMessageId).get()).size, 1);
  const projected = (await restaurant.collection('whatsappMessages').where('wamid', '==', event.providerMessageId).get()).docs[0].data();
  assert.equal(projected.aiSuggestion.approvalStatus, 'pending_approval');
  assert.equal(projected.aiSuggestion.source, 'deterministic_fallback');
  assert.ok(projected.customerId > 0);
  const customer = restaurant.collection('customers').doc(String(projected.customerId));
  assert.equal((await customer.get()).data()?.normalizedPhone, '15550000001');
  const prefs = await restaurant.collection('communicationPreferences').where('customerId', '==', projected.customerId).get();
  assert.equal(prefs.size, 1);
  assert.equal(prefs.docs[0].data().whatsappOptIn, false);
  assert.equal((await restaurant.collection('customerActivities').get()).size, 1);
  await prefs.docs[0].ref.update({ doNotContact: true });
  const complaint = extractPbosWhatsappEvents(binding, envelope({ messages: [{
    id: 'wamid.synthetic-worker-complaint', from: '15550000001', type: 'text', text: { body: 'Refund complaint' }, timestamp: '1700000002'
  }] }))[0];
  await stagePbosWhatsappEvents(adapter, [complaint]);
  assert.equal(await projectPbosWhatsappEvent(db, binding, complaint.id), 'projected');
  const complaintRecord = (await restaurant.collection('whatsappMessages').where('wamid', '==', complaint.providerMessageId).get()).docs[0].data();
  assert.equal(complaintRecord.customerId, projected.customerId);
  assert.equal(complaintRecord.escalated, true);
  assert.equal(complaintRecord.aiSuggestion.approvalStatus, 'pending_approval');
  assert.equal((await restaurant.collection('customers').get()).size, 1);
  assert.equal((await prefs.docs[0].ref.get()).data()?.doNotContact, true);
  assert.equal((await prefs.docs[0].ref.get()).data()?.whatsappOptIn, false);
  assert.equal((await restaurant.collection('customerActivities').get()).size, 2);
  assert.equal((await adapter.getDoc<any>(PBOS_WHATSAPP_INBOX, event.id))?.state, 'projected');
  assert.equal(await projectPbosWhatsappEvent(db, binding, event.id), 'skipped');
  for (const context of [env.unauthenticatedContext(), env.authenticatedContext('whatsapp-test-owner', {
    email: 'owner@example.test', email_verified: true, pbos_role: 'owner'
  })]) {
    const client = context.firestore();
    await assertFails(getDoc(doc(client, PBOS_WHATSAPP_INBOX, event.id)));
    await assertFails(getDocs(collection(client, PBOS_WHATSAPP_INBOX)));
    await assertFails(setDoc(doc(client, PBOS_WHATSAPP_INBOX, 'forged'), { state: 'pending' }));
  }

  const statusEvent = (status: string) => extractPbosWhatsappEvents(binding, envelope({ statuses: [{
    id: 'wamid.synthetic-delivery', status, recipient_id: '15550000001', timestamp: '1700000001'
  }] }))[0];
  const delivered = statusEvent('delivered');
  await stagePbosWhatsappEvents(adapter, [delivered]);
  assert.equal(await projectPbosWhatsappEvent(db, binding, delivered.id), 'awaiting_correlation');
  const outbound = restaurant.collection('whatsappMessages').doc('987654');
  await outbound.set({ id: 987654, restaurantId: binding.restaurantId, ownerUid: 'whatsapp-test-owner',
    wamid: delivered.providerMessageId, direction: 'outbound', deliveryMode: 'meta_cloud_api', status: 'sent',
    customerPhone: '15550000001' });
  assert.equal(await projectPbosWhatsappEvent(db, binding, delivered.id), 'projected');
  assert.equal((await outbound.get()).data()?.status, 'delivered');
  const read = statusEvent('read');
  const sent = statusEvent('sent');
  await stagePbosWhatsappEvents(adapter, [read, sent]);
  await projectPbosWhatsappEvent(db, binding, read.id);
  await projectPbosWhatsappEvent(db, binding, sent.id);
  assert.equal((await outbound.get()).data()?.status, 'read');
});

test('credential, location and integration writes bind the restaurant field to its path', async () => {
  const uid = 'tenant-binding-owner';
  const rid = 999903;
  const foreignRid = 999904;
  await db.doc(`restaurants/${rid}`).set({ id: rid, ownerUid: uid });
  await db.doc(`restaurants/${foreignRid}`).set({ id: foreignRid, ownerUid: 'other-tenant' });
  const client = env.authenticatedContext(uid, { email: 'binding@example.test', email_verified: true }).firestore();
  const now = '2026-01-01T00:00:00Z';
  const fixtures = [
    { col: 'credentials', id: 'test_provider', data: { restaurantId: rid, ownerUid: uid, provider: 'test_provider', encryptedPayload: 'fixture', iv: 'fixture', authTag: 'fixture', updatedAt: now } },
    { col: 'locations', id: '123', data: { id: 123, restaurantId: rid, ownerUid: uid, name: 'Fixture', address: 'Test', city: 'Test' } },
    { col: 'integrations', id: '123', data: { id: 123, restaurantId: rid, ownerUid: uid, provider: 'test_provider', status: 'disconnected' } },
  ];
  for (const fixture of fixtures) {
    const ref = doc(client, 'restaurants', String(rid), fixture.col, fixture.id);
    await assertFails(setDoc(ref, { ...fixture.data, restaurantId: foreignRid }));
    await assertSucceeds(setDoc(ref, fixture.data));
    await assertFails(updateDoc(ref, { restaurantId: foreignRid }));
    await assertFails(getDoc(doc(env.authenticatedContext('other-tenant', { email: 'other@example.test', email_verified: true }).firestore(), ref.path)));
    await assertFails(setDoc(doc(client, 'restaurants', String(foreignRid), fixture.col, fixture.id), { ...fixture.data, restaurantId: foreignRid }));
  }
});

test('Google OAuth pending state is server-only even for a verified owner', async () => {
  const ref = 'pbosGoogleOAuthStates/synthetic-state';
  await db.doc(ref).set({ expiresAt: 1000, encryptedPayload: 'fixture', iv: 'fixture', authTag: 'fixture' });
  for (const context of [env.unauthenticatedContext(), env.authenticatedContext('tenant-binding-owner', { email: 'binding@example.test', email_verified: true, pbos_role: 'owner' })]) {
    const client = context.firestore();
    await assertFails(getDoc(doc(client, ref)));
    await assertFails(setDoc(doc(client, ref), { expiresAt: 2000 }));
    await assertFails(deleteDoc(doc(client, ref)));
  }
});

test('membership writes bind organisation identity to the parent path and deny foreign users', async () => {
  const ownerUid = 'membership-rule-owner';
  const memberUid = 'membership-rule-viewer';
  const organisationId = 88101;
  const path = `organisations/${organisationId}`;
  await db.doc(path).set({ id: organisationId, ownerUid });
  const owner = env.authenticatedContext(ownerUid, { email: 'owner@example.invalid', email_verified: true }).firestore();
  const member = env.authenticatedContext(memberUid, { email: 'member@example.invalid', email_verified: true }).firestore();
  const outsider = env.authenticatedContext('foreign-member', { email: 'member@example.invalid', email_verified: true }).firestore();
  const memberPath = `${path}/members/88401`;
  const record = {
    id: 88401, organisationId, ownerUid, userUid: memberUid,
    email: 'member@example.invalid', displayName: 'Member', role: 'viewer',
    status: 'active', assignedOutletIds: ['outlet-one'], createdAt: '2026-01-01T00:00:00Z',
  };
  await assertFails(setDoc(doc(owner, memberPath), { ...record, organisationId: organisationId + 1 }));
  await assertSucceeds(setDoc(doc(owner, memberPath), record));
  await assertSucceeds(getDoc(doc(member, memberPath)));
  await assertFails(getDoc(doc(outsider, memberPath)));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), memberPath)));
  await assertFails(updateDoc(doc(member, memberPath), { role: 'owner' }));
  await assertFails(updateDoc(doc(member, memberPath), { assignedOutletIds: ['foreign-outlet'] }));
});

