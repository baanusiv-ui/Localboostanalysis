import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { initializeApp as initAdmin, deleteApp as deleteAdmin } from 'firebase-admin/app';
import { getFirestore as adminFirestore } from 'firebase-admin/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectFirestoreEmulator, getFirestore, collection, query, where, getDocs, deleteDoc, doc, getDoc, setDoc, updateDoc, terminate } from 'firebase/firestore';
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
  const unverifiedApp = initializeApp({ projectId }, 'named-db-unverified-test');
  const unverified = getFirestore(unverifiedApp, databaseId);
  const anonApp = initializeApp({ projectId }, 'named-db-anon-test');
  const owner = getFirestore(ownerApp, databaseId);
  const other = getFirestore(otherApp, databaseId);
  const anon = getFirestore(anonApp, databaseId);
  const uid = 'named-test-owner';
  connectFirestoreEmulator(owner, '127.0.0.1', 8085, { mockUserToken: { sub: uid, email: 'owner@example.test', email_verified: true } });
  connectFirestoreEmulator(other, '127.0.0.1', 8085, { mockUserToken: { sub: 'named-other-owner', email: 'other@example.test', email_verified: true } });
  connectFirestoreEmulator(unverified, '127.0.0.1', 8085, { mockUserToken: { sub: uid, email: 'owner@example.test', email_verified: false } });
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

    // First-time growth persistence must use an owner-scoped list and authorized create,
    // rather than weakening the intentionally denied missing-document GET.
    for (const col of ['pbosGrowthConfig', 'pbosGrowthAlerts']) {
      const path = col + '/growth-scope-fixture';
      const ownedQuery = query(collection(owner, col), where('ownerUid', '==', uid), where('outletId', '==', 'fixture-outlet'));
      const data = { id: 'growth-scope-fixture', ownerUid: uid, organisationId: 999951, restaurantId: 999951, outletId: 'fixture-outlet', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' };
      await assertFails(getDoc(doc(owner, path)));
      assert.equal((await assertSucceeds(getDocs(ownedQuery))).size, 0);
      await assertFails(setDoc(doc(other, path), data));
      await assertSucceeds(setDoc(doc(owner, path), data));
      assert.equal((await assertSucceeds(getDocs(ownedQuery))).size, 1);
      await assertFails(getDoc(doc(other, path)));
      await assertFails(getDocs(query(collection(other, col), where('ownerUid', '==', uid), where('outletId', '==', 'fixture-outlet'))));
      await assertFails(updateDoc(doc(owner, path), { organisationId: 999952 }));
    }

    // Direct shared operations must preserve the original per-collection grants.
    const ownerLocations = query(collection(owner, restaurant + '/locations'), where('ownerUid', '==', uid));
    assert.equal((await assertSucceeds(getDocs(ownerLocations))).size, 1);
    await assertFails(getDocs(collection(owner, restaurant + '/locations')));
    await assertFails(getDocs(query(collection(other, restaurant + '/locations'), where('ownerUid', '==', uid))));
    await assertFails(getDocs(query(collection(unverified, restaurant + '/locations'), where('ownerUid', '==', uid))));
    await assertFails(getDoc(doc(unverified, location)));
    await assertFails(deleteDoc(doc(other, location)));

    const immutableMessage = restaurant + '/whatsappMessages/shared-rule-fixture';
    const unlisted = restaurant + '/unlistedPhaseFourFixture/shared-rule-fixture';
    const invalidId = restaurant + '/locations/invalid.id';
    const malformed = restaurant + '/locations/missing-owner';
    for (const path of [immutableMessage, unlisted, invalidId]) {
      await database.doc(path).set({ ownerUid: uid });
    }
    await database.doc(malformed).set({ restaurantId: 999951 });
    await assertSucceeds(getDoc(doc(owner, immutableMessage)));
    await assertFails(deleteDoc(doc(owner, immutableMessage)));
    await assertFails(getDoc(doc(owner, unlisted)));
    await assertFails(deleteDoc(doc(owner, unlisted)));
    await assertFails(getDocs(query(collection(owner, restaurant + '/unlistedPhaseFourFixture'), where('ownerUid', '==', uid))));
    await assertFails(getDoc(doc(owner, invalidId)));
    await assertFails(deleteDoc(doc(owner, invalidId)));
    await assertSucceeds(getDoc(doc(owner, malformed)));
    await assertFails(getDocs(collection(owner, restaurant + '/locations')));
    await assertSucceeds(deleteDoc(doc(owner, location)));
    assert.equal((await adminFirestore(admin).doc(location).get()).exists, false);
  } finally {
    await Promise.allSettled([terminate(owner), terminate(other), terminate(anon), terminate(unverified)]);
    await Promise.allSettled([deleteApp(ownerApp), deleteApp(otherApp), deleteApp(anonApp), deleteApp(unverifiedApp), deleteAdmin(admin)]);
  }
});
