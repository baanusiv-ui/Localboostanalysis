import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteApp as deleteAdminApp, initializeApp as initializeAdminApp } from 'firebase-admin/app';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectFirestoreEmulator, doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };

const host = '127.0.0.1';
const port = 8186;
if (process.env.FIRESTORE_EMULATOR_HOST !== `${host}:${port}`) {
  throw new Error('The named Firestore database test requires the local demo emulator.');
}

test('named Firestore database allows verified owner reads and denies unauthenticated, unverified and cross-tenant reads', async (t) => {
  const projectId = 'demo-pbos-parity';
  const databaseId = firebaseConfig.firestoreDatabaseId;
  const admin = initializeAdminApp({ projectId }, 'named-database-admin-test');
  const organisation = getAdminFirestore(admin, databaseId).collection('organisations').doc();
  const ownerUid = 'named-database-owner';
  t.after(async () => {
    try { await organisation.delete(); }
    finally { await deleteAdminApp(admin); }
  });
  await organisation.set({ ownerUid });

  const cases = [
    { name: 'owner', token: { sub: ownerUid, email: 'owner@example.invalid', email_verified: true } },
    { name: 'unauthenticated' },
    { name: 'unverified', token: { sub: ownerUid, email: 'owner@example.invalid', email_verified: false } },
    { name: 'other-tenant', token: { sub: 'other-tenant', email: 'other@example.invalid', email_verified: true } },
  ];
  for (const { name, token } of cases) {
    const app = initializeApp({ projectId }, `named-database-${name}`);
    try {
      const db = getFirestore(app, databaseId);
      connectFirestoreEmulator(db, host, port, { mockUserToken: token });
      const read = getDocFromServer(doc(db, organisation.path));
      if (name === 'owner') assert.equal((await read).data()?.ownerUid, ownerUid);
      else await assert.rejects(read, { code: 'permission-denied' }, name);
    } finally {
      await deleteApp(app);
    }
  }
});
