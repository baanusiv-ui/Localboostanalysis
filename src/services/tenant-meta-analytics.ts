import { getDoc } from '../db/firestore-rest.ts';
import { decryptCredential } from '../lib/crypto.ts';
import { isSyntheticMetaToken } from './unified-feedback-service.ts';
import type { MetaConnectorCredentials, MetaMetricsSnapshot } from './data-intelligence-connectors.ts';

type SocialProvider = 'meta' | 'facebook' | 'instagram';
type VaultRow = Record<string, any>;
type Grant = { provider: SocialProvider; token: string; pageId: string | null; instagramId: string | null; pageName: string | null; instagramHandle: string | null };

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** A row must match its exact tenant and provider before the decrypt callback is invoked. */
export function selectTenantMetaGrant(params: {
  row: VaultRow | null;
  provider: SocialProvider;
  restaurantId: number;
  ownerUid: string;
  decrypt: (row: VaultRow) => VaultRow;
  now?: number;
}): Grant | null {
  const { row, provider, restaurantId, ownerUid } = params;
  if (!row || row.provider !== provider || row.ownerUid !== ownerUid ||
      Number(row.restaurantId) !== restaurantId || !row.encryptedPayload || !row.iv || !row.authTag) return null;
  if (row.expiresAt != null) {
    const expiry = Date.parse(String(row.expiresAt));
    if (!Number.isFinite(expiry) || expiry <= (params.now ?? Date.now())) return null;
  }
  try {
    const dec = params.decrypt(row);
    if (dec.whatsappMetaAppId || dec.phoneNumberId || dec.wabaId ||
        (dec.provider && dec.provider !== provider)) return null;
    const token = text(provider === 'instagram' ? dec.accessToken : dec.pageAccessToken || dec.accessToken);
    if (!token || isSyntheticMetaToken(token)) return null;
    if (dec.expiresAt != null) {
      const expiry = Date.parse(String(dec.expiresAt));
      if (!Number.isFinite(expiry) || expiry <= (params.now ?? Date.now())) return null;
    }
    return { provider, token, pageId: text(dec.facebookPageId || dec.pageId), instagramId: text(dec.instagramBusinessId),
      pageName: text(dec.facebookPageName || dec.pageName), instagramHandle: text(dec.instagramHandle) };
  } catch { return null; }
}

/** Read only the restaurant's dedicated social vaults; no global/disk/WhatsApp fallback. */
export async function loadTenantMetaAnalyticsCredentials(params: {
  restaurantId: number; ownerUid: string; idToken: string;
}): Promise<MetaConnectorCredentials> {
  const providers = ['meta', 'facebook', 'instagram'] as const;
  const grants = await Promise.all(providers.map(async provider => {
    const row = await getDoc<VaultRow>(`restaurants/${params.restaurantId}/credentials/${provider}`, params.idToken).catch(() => null);
    return selectTenantMetaGrant({ ...params, provider, row,
      decrypt: item => decryptCredential<VaultRow>(item.encryptedPayload, item.iv, item.authTag) });
  }));
  const [meta, fb, ig] = grants;
  const facebook = fb?.pageId ? fb : meta?.pageId ? meta : null;
  const instagram = ig?.instagramId ? ig : meta?.instagramId ? meta : null;
  return {
    accessToken: null,
    facebookAccessToken: facebook?.token ?? null,
    instagramAccessToken: instagram?.token ?? null,
    facebookPageId: facebook?.pageId ?? null,
    facebookPageName: facebook?.pageName ?? null,
    instagramBusinessId: instagram?.instagramId ?? null,
    instagramHandle: instagram?.instagramHandle ?? null,
  };
}

/** Provider responses, not configured tokens or global cache, determine live status. */
export function summarizeTenantMetaAnalytics(snapshot: MetaMetricsSnapshot) {
  return {
    connected: snapshot.connected,
    tokenValidityStatus: snapshot.connected ? 'ACTIVE' : 'UNVERIFIED',
    verifiedScopes: [] as string[],
    missingScopes: snapshot.missingPermissions,
    lastHealthCheckAt: snapshot.lastSyncedAt,
  };
}
