import { createHash, randomBytes } from 'node:crypto';
import { encryptCredential, decryptCredential, type EncryptedCredentialRecord } from '../lib/crypto.ts';
import { GOOGLE_OAUTH_CALLBACK_PATH, resolveActiveOAuthOrigin, type PendingGoogleOAuthState } from '../lib/google-oauth.ts';
import type { PbosPersistenceAdapter } from './pbos-firestore-store.ts';

export const PBOS_GOOGLE_OAUTH_STATES = 'pbosGoogleOAuthStates';
type Binding = Omit<PendingGoogleOAuthState, 'state' | 'origin' | 'redirectUri' | 'createdAt' | 'expiresAt'> & { clientId: string; originCandidate?: string | null };
type Pending = PendingGoogleOAuthState & { clientId: string };
type Stored = EncryptedCredentialRecord & { expiresAt: number };
const digest = (state: string) => createHash('sha256').update(state).digest('hex');

function requireServerStore(adapter: PbosPersistenceAdapter) {
  if (adapter.driverName === 'firestore_rest' ||
      (process.env.NODE_ENV === 'production' && adapter.driverName !== 'firestore_admin')) {
    throw new Error('Server-side Google OAuth state storage required.');
  }
}

export async function issuePbosGoogleOAuthState(adapter: PbosPersistenceAdapter, binding: Binding, now = Date.now()): Promise<Pending> {
  requireServerStore(adapter);
  if (!binding.ownerUid || !binding.idToken || !binding.clientId ||
      !Number.isSafeInteger(binding.restaurantId) || binding.restaurantId <= 0 ||
      !Number.isSafeInteger(binding.organisationId) || binding.organisationId <= 0) throw new Error('Invalid Google OAuth binding.');
  const { originCandidate, ...fields } = binding;
  const origin = resolveActiveOAuthOrigin(originCandidate);
  const state = randomBytes(32).toString('hex');
  const record: Pending = { ...fields, state, origin, redirectUri: origin + GOOGLE_OAUTH_CALLBACK_PATH, createdAt: now, expiresAt: now + 600_000 };
  const encrypted = encryptCredential({ ...record });
  await adapter.runTransaction(async tx => {
    tx.create(PBOS_GOOGLE_OAUTH_STATES, digest(state), { ...encrypted, expiresAt: record.expiresAt });
  });
  return record;
}

export async function consumePbosGoogleOAuthState(adapter: PbosPersistenceAdapter, state: unknown, now = Date.now()): Promise<Pending | null> {
  requireServerStore(adapter);
  if (typeof state !== 'string' || !/^[a-f0-9]{64}$/.test(state)) return null;
  return adapter.runTransaction(async tx => {
    const id = digest(state);
    const saved = await tx.get<Stored>(PBOS_GOOGLE_OAUTH_STATES, id);
    if (!saved) return null;
    // Atomically remove both the state and encrypted bearer token, including expired states.
    tx.delete(PBOS_GOOGLE_OAUTH_STATES, id);
    if (!Number.isFinite(saved.expiresAt) || saved.expiresAt <= now) return null;
    const value = decryptCredential<Pending & Record<string, unknown>>(saved.encryptedPayload, saved.iv, saved.authTag);
    if (value.state !== state || value.expiresAt !== saved.expiresAt || value.expiresAt <= now) return null;
    return value;
  });
}
