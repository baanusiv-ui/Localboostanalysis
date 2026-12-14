import { getDoc } from '../db/firestore-rest.ts';
import { decryptCredential } from '../lib/crypto.ts';
import { isSyntheticMetaToken } from './unified-feedback-service.ts';
import type { MetaConnectorCredentials, MetaMetricsSnapshot } from './data-intelligence-connectors.ts';

type SocialProvider = 'meta' | 'facebook' | 'instagram';
type VaultRow = Record<string, any>;
export type TenantMetaGrant = { provider: SocialProvider; token: string; pageId: string | null; instagramId: string | null; pageName: string | null; instagramHandle: string | null };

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
}): TenantMetaGrant | null {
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
    // Canonical selection writes pageId. An explicitly cleared field must not revive a legacy alias.
    const pageId = text(provider === 'meta' && Object.prototype.hasOwnProperty.call(dec, 'pageId')
      ? dec.pageId : dec.facebookPageId ?? dec.pageId);
    return { provider, token, pageId, instagramId: text(dec.instagramBusinessId),
      pageName: text(provider === 'meta' && Object.prototype.hasOwnProperty.call(dec, 'pageName')
        ? dec.pageName : dec.facebookPageName ?? dec.pageName), instagramHandle: text(dec.instagramHandle) };
  } catch { return null; }
}

/** The canonical Meta vault defines the selected account pair. Platform-specific
 * grants may be used only for the same selected identity. An absent, expired or
 * unreadable canonical grant is not permission to resurrect historical accounts. */
export function resolveTenantMetaAnalyticsGrants(
  meta: TenantMetaGrant | null,
  fb: TenantMetaGrant | null,
  ig: TenantMetaGrant | null,
): MetaConnectorCredentials {
  const canonical = meta?.provider === 'meta' ? meta : null;
  const facebook = canonical?.pageId
    ? (fb?.provider === 'facebook' && fb.pageId === canonical.pageId ? fb : canonical) : null;
  const instagram = canonical?.instagramId
    ? (ig?.provider === 'instagram' && ig.instagramId === canonical.instagramId &&
      (!ig.pageId || ig.pageId === canonical.pageId) ? ig : canonical) : null;
  return {
    accessToken: null,
    facebookAccessToken: facebook?.token ?? null,
    instagramAccessToken: instagram?.token ?? null,
    facebookPageId: facebook ? canonical!.pageId : null,
    facebookPageName: facebook ? canonical!.pageName ?? facebook.pageName : null,
    instagramBusinessId: instagram ? canonical!.instagramId : null,
    instagramHandle: instagram ? canonical!.instagramHandle ?? instagram.instagramHandle : null,
  };
}

/** Read only tenant-bound social vaults; never fall back to global/disk/WhatsApp credentials. */
export async function loadTenantMetaAnalyticsCredentials(params: {
  restaurantId: number; ownerUid: string; idToken: string;
}): Promise<MetaConnectorCredentials> {
  const providers = ['meta', 'facebook', 'instagram'] as const;
  const grants = await Promise.all(providers.map(async provider => {
    const row = await getDoc<VaultRow>(`restaurants/${params.restaurantId}/credentials/${provider}`, params.idToken).catch(() => null);
    return selectTenantMetaGrant({ ...params, provider, row,
      decrypt: item => decryptCredential<VaultRow>(item.encryptedPayload, item.iv, item.authTag) });
  }));
  return resolveTenantMetaAnalyticsGrants(...grants as [TenantMetaGrant | null, TenantMetaGrant | null, TenantMetaGrant | null]);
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
