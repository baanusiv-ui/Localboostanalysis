import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { initializeApp as initAdmin, deleteApp as deleteAdmin } from 'firebase-admin/app';
import { getFirestore as adminFirestore } from 'firebase-admin/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectFirestoreEmulator, getFirestore, doc, getDoc, setDoc, updateDoc, terminate } from 'firebase/firestore';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';

// This suite must never connect to the real project.
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8085') {
  throw new Error('Named database tests require the local demo emulator.');
}
const projectId = 'demo-pbos-parity';
const databaseId = 'ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7';

test('named database loads candidate rules, isolates tenants and denies browser OAuth state access', async () => {
  const admin = initAdmin({ projectId }, 'named-db-admin-test');
  const database = adminFirestore(admin, databaseId);
  const ownerApp = initializeApp({ projectId }, 'named-db-owner-test');
  const otherApp = initializeApp({ projectId }, 'named-db-other-test');
  const anonApp = initializeApp({ projectId }, 'named-db-anon-test');
  const owner = getFirestore(ownerApp, databaseId);
  const other = getFirestore(otherApp, databaseId);
  const anon = getFirestore(anonApp, databaseId);
  const uid = 'named-test-owner';
  connectFirestoreEmulator(owner, '127.0.0.1', 8085, { mockUserToken: { sub: uid, email: 'owner@example.test', email_verified: true } });
  connectFirestoreEmulator(other, '127.0.0.1', 8085, { mockUserToken: { sub: 'named-other-owner', email: 'other@example.test', email_verified: true } });
  connectFirestoreEmulator(anon, '127.0.0.1', 8085);
  const restaurant = 'restaurants/999951';
  const location = restaurant + '/locations/123';
  const state = 'pbosGoogleOAuthStates/named-fixture';
  const org = 'organisations/999951';
  try {
    // The pinned Firebase CLI ignores multi-database config. Load the exact
    // candidate rules explicitly on loopback for this database; never fall back
    // to open rules or skip any negative assertion.
    const rules = readFileSync('firestore.rules', 'utf8');
    const endpoint = 'http://127.0.0.1:8085/emulator/v1/projects/' + projectId +
      '/databases/' + databaseId + ':securityRules';
    const response = await fetch(endpoint, {
      method: 'PUT',
      redirect: 'error',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: rules }] } }),
    });
    assert.ok(response.ok, 'Named database rule load failed: HTTP ' + response.status);
    const result = await response.json() as { issues?: Array<{ severity?: string }> };
    assert.ok(!result.issues?.some(issue => issue.severity === 'ERROR'), 'Named database rules compilation failed');
    console.log('Named Firestore rules SHA-256: ' + createHash('sha256').update(rules).digest('hex'));
    await database.doc(org).set({ id: 999951, ownerUid: uid });
    await database.doc(restaurant).set({ id: 999951, organisationId: 999951, ownerUid: uid });
    await database.doc(state).set({ expiresAt: 1000 });
    const row = { id: 123, restaurantId: 999951, ownerUid: uid, name: 'Fixture', address: 'Test', city: 'Test' };
    // Positive read plus exact permission-denied assertions detect both missing rules and wrong database.
    assert.equal((await assertSucceeds(getDoc(doc(owner, restaurant)))).data()?.ownerUid, uid);
    await assertFails(getDoc(doc(other, restaurant)));
    await assertFails(getDoc(doc(anon, restaurant)));
    await assertFails(setDoc(doc(owner, location), { ...row, restaurantId: 999952 }));
    await assertSucceeds(setDoc(doc(owner, location), row));
    await assertFails(updateDoc(doc(owner, location), { restaurantId: 999952 }));
    await assertFails(getDoc(doc(other, location)));
    await assertFails(getDoc(doc(owner, state)));
    await assertFails(getDoc(doc(anon, state)));
    assert.equal((await database.doc(location).get()).data()?.restaurantId, 999951);
    assert.equal((await adminFirestore(admin).doc(location).get()).exists, false);
  } finally {
    await Promise.allSettled([terminate(owner), terminate(other), terminate(anon)]);
    await Promise.allSettled([deleteApp(ownerApp), deleteApp(otherApp), deleteApp(anonApp), deleteAdmin(admin)]);
  }
});
