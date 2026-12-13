import { randomBytes, createHash } from 'node:crypto';
import type { PbosPersistenceAdapter } from './pbos-firestore-store.ts';

export const PBOS_META_OAUTH_STATES = 'pbosMetaOAuthStates';
export interface MetaOAuthBinding {
  uid: string;
  organisationId: number;
  restaurantId: number;
  appId: string;
  redirectUri: string;
}
interface StateRecord extends MetaOAuthBinding { expiresAt: number; consumedAt: number | null; }
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

export function resolveTrustedMetaRedirect(env: Record<string, string | undefined>): string {
  const explicit = String(env.META_REDIRECT_URI || '').trim();
  const origin = String(env.PRODUCTION_APP_URL || env.APP_URL || env.PAANAGAM_INTELLIGENCE_URL || '').trim().replace(/\/+$/, '');
  const candidate = explicit || (origin ? origin + '/auth/meta/callback' : '');
  const url = new URL(candidate);
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/auth/meta/callback') throw new Error('Invalid Meta callback configuration.');
  const local = ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if (env.NODE_ENV === 'production') {
    if (url.protocol !== 'https:' || local || /ais-dev-|ais-pre-/.test(url.hostname)) throw new Error('Stable HTTPS Meta callback required.');
  } else if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw new Error('Invalid Meta callback protocol.');
  return url.href;
}

function assertServerAdapter(adapter: PbosPersistenceAdapter) {
  if (adapter.driverName === 'firestore_rest' ||
      (process.env.NODE_ENV === 'production' && adapter.driverName !== 'firestore_admin')) throw new Error('Server-side OAuth state storage required.');
}
export async function issuePbosMetaOAuthState(adapter: PbosPersistenceAdapter, binding: MetaOAuthBinding, now = Date.now()): Promise<string> {
  assertServerAdapter(adapter);
  if (!binding.uid || !Number.isSafeInteger(binding.organisationId) || binding.organisationId <= 0 ||
      !Number.isSafeInteger(binding.restaurantId) || binding.restaurantId <= 0 || !binding.appId || !binding.redirectUri) throw new Error('Invalid OAuth binding.');
  const state = randomBytes(32).toString('hex');
  await adapter.runTransaction(async tx => {
    tx.create(PBOS_META_OAUTH_STATES, digest(state), { ...binding, expiresAt: now + 10 * 60_000, consumedAt: null });
  });
  return state;
}

export async function consumePbosMetaOAuthState(adapter: PbosPersistenceAdapter, state: unknown, binding: MetaOAuthBinding, now = Date.now()): Promise<boolean> {
  assertServerAdapter(adapter);
  if (typeof state !== 'string' || !/^[a-f0-9]{64}$/.test(state)) return false;
  return adapter.runTransaction(async tx => {
    const id = digest(state);
    const saved = await tx.get<StateRecord>(PBOS_META_OAUTH_STATES, id);
    if (!saved || saved.consumedAt !== null || saved.expiresAt <= now ||
        saved.uid !== binding.uid || saved.organisationId !== binding.organisationId ||
        saved.restaurantId !== binding.restaurantId || saved.appId !== binding.appId ||
        saved.redirectUri !== binding.redirectUri) return false;
    tx.set(PBOS_META_OAUTH_STATES, id, { ...saved, consumedAt: now });
    return true;
  });
}
