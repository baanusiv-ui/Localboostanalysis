import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

if (process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099') {
  throw new Error('Firebase Auth session tests require the local demo emulator.');
}

test('Firebase Auth emulator verifies a valid session and rejects disabled, revoked and deleted users', async (t) => {
  const app = initializeApp({ projectId: 'demo-pbos-parity' }, 'pbos-session-test');
  const auth = getAuth(app);
  const uid = 'pbos-session-fixture';
  const email = 'firebase-session@example.invalid';
  const password = 'demo account only';
  t.after(async () => {
    try { await auth.deleteUser(uid); } catch (error) {
      if ((error as { code?: string }).code !== 'auth/user-not-found') throw error;
    } finally { await deleteApp(app); }
  });
  await auth.createUser({ uid, email, password, emailVerified: true });
  const response = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-only', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  assert.equal(response.status, 200);
  const { idToken } = await response.json() as { idToken: string };
  const session = await auth.verifyIdToken(idToken, true);
  assert.equal(session.uid, uid);
  assert.equal(session.aud, 'demo-pbos-parity');
  await auth.updateUser(uid, { disabled: true });
  await assert.rejects(auth.verifyIdToken(idToken, true), { code: 'auth/user-disabled' });
  await auth.updateUser(uid, { disabled: false });
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, (session.auth_time + 1) * 1000 - Date.now() + 50)));
  await auth.revokeRefreshTokens(uid);
  await assert.rejects(auth.verifyIdToken(idToken, true), { code: 'auth/id-token-revoked' });
  await auth.deleteUser(uid);
  await assert.rejects(auth.verifyIdToken(idToken, true), { code: 'auth/user-not-found' });
});
