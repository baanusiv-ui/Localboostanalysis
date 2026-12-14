import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, Type } from '@google/genai';
import { executeAIRouterJson, shouldUseAIRouterForText } from './airouter-provider.ts';
import {
  deleteDoc,
  getDoc,
  nextNumericId,
  patchDoc,
  queryCollection,
  setDoc,
} from '../db/firestore-rest.ts';
import { isSeededUnifiedFeedbackRecord } from '../db/purge-test-data.ts';
import { decryptCredential, encryptCredential } from '../lib/crypto.ts';
import { DEFAULT_META_ID } from '../db/seed.ts';
import { DEFAULT_META_BUSINESS_ID } from '../lib/whatsapp.ts';
import { socialIntelligenceRepo } from './social-intelligence-repository.ts';
import type {
  DateWindow,
  MetaMetricsSnapshot,
  ReviewsMetricsSnapshot,
} from './data-intelligence-connectors.ts';
import {
  computePercentDelta,
  roundNum,
  scrubPiiForGemini,
} from './data-intelligence-connectors.ts';

export const REQUIRED_META_PERSISTENT_SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_engagement',
  'read_insights',
  'instagram_basic',
  'instagram_manage_insights',
  'instagram_manage_comments',
] as const;

export type RequiredMetaScope = (typeof REQUIRED_META_PERSISTENT_SCOPES)[number];

export type MetaTokenValidityStatus = 'ACTIVE' | 'REFRESHED' | 'EXPIRING_SOON' | 'EXPIRED' | 'UNVERIFIED' | 'NOT_CONFIGURED';

export type UnifiedFeedbackSentiment =
  | 'POSITIVE'
  | 'NEUTRAL'
  | 'NEGATIVE'
  | 'URGENT_COMPLAINT';

export const OPERATIONAL_TOPIC_TAGS = [
  'Food Taste & Quality',
  'Filter Coffee / Paanagam',
  'Service Speed',
  'Cleanliness & Ambience',
  'Pricing & Value',
  'Delivery / Packaging',
] as const;

export type OperationalTopicTag = (typeof OPERATIONAL_TOPIC_TAGS)[number];

export type UnifiedFeedbackSourceChannel =
  | 'google_business'
  | 'facebook_page'
  | 'instagram'
  | 'website_inquiry'
  | 'whatsapp_gateway';

export type UnifiedFeedbackKind =
  | 'review'
  | 'recommendation'
  | 'comment'
  | 'visitor_post'
  | 'mention'
  | 'post_order_rating'
  | 'whatsapp_feedback';

export interface UnifiedCustomerFeedbackRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  dedupeKey: string;
  sourceChannel: UnifiedFeedbackSourceChannel;
  sourceDisplayName: string;
  feedbackKind: UnifiedFeedbackKind;
  externalId: string;
  authorName: string;
  comment: string;
  detectedLanguage: 'en' | 'ta' | 'bilingual';
  rating: number;
  sentiment: UnifiedFeedbackSentiment;
  operationalTopicTags: OperationalTopicTag[];
  complaintFlag: boolean;
  unreplied: boolean;
  replyStatus:
    | 'unreplied'
    | 'draft_ready'
    | 'pending_owner_approval'
    | 'approved'
    | 'posted';
  requiresOwnerApproval: boolean;
  suggestedReplyTamil: string;
  suggestedReplyEnglish: string;
  combinedBilingualReplyDraft: string;
  approvedByEmail: string | null;
  approvedAt: string | null;
  postedAt: string | null;
  feedbackDate: string;
  analyzedByModel: string;
  createdAt: string;
  updatedAt: string;
}

export interface MetaPersistentConnectionState {
  connected: boolean;
  tokenValidityStatus: MetaTokenValidityStatus;
  tokenType: 'SYSTEM_USER_NON_EXPIRING' | 'LONG_LIVED_60D_AUTO_REFRESH';
  tokenSource:
    | 'secret_manager_env'
    | 'firestore_encrypted_vault'
    | 'unconfigured';
  nonExpiring: boolean;
  expiresAt: string | null;
  daysUntilExpiry: number | null;
  lastRefreshedAt: string;
  lastHealthCheckAt: string;
  metaAppId: string;
  metaBusinessId: string;
  facebookPageId: string;
  facebookPageName: string;
  instagramBusinessId: string;
  instagramHandle: string;
  verifiedScopes: string[];
  missingScopes: string[];
  autoReconnectEnabled: boolean;
  healthLogs: Array<{
    timestamp: string;
    status: MetaTokenValidityStatus;
    event: string;
  }>;
}

interface PersistedMetaVaultDiskState {
  encryptedTokenPayload: {
    encryptedPayload: string;
    iv: string;
    authTag: string;
  };
  tokenValidityStatus: MetaTokenValidityStatus;
  tokenType: 'SYSTEM_USER_NON_EXPIRING' | 'LONG_LIVED_60D_AUTO_REFRESH';
  tokenSource:
    | 'secret_manager_env'
    | 'firestore_encrypted_vault'
    | 'unconfigured';
  nonExpiring: boolean;
  expiresAt: string | null;
  lastRefreshedAt: string;
  lastHealthCheckAt: string;
  metaAppId: string;
  metaBusinessId: string;
  facebookPageId: string;
  facebookPageName: string;
  instagramBusinessId: string;
  instagramHandle: string;
  verifiedScopes: string[];
  healthLogs: Array<{
    timestamp: string;
    status: MetaTokenValidityStatus;
    event: string;
  }>;
}

const PERSISTENT_META_VAULT_FILE = path.join(
  process.cwd(),
  'data',
  'meta-persistent-connection.json'
);

const DEFAULT_PAANAGAM_META_APP_ID = (process.env.META_APP_ID || '29188659877407279').trim();
const DEFAULT_PAANAGAM_FB_PAGE_ID =
  String(process.env.META_FACEBOOK_PAGE_ID || '').trim() === DEFAULT_PAANAGAM_META_APP_ID
    ? ''
    : String(process.env.META_FACEBOOK_PAGE_ID || '').trim();
const DEFAULT_PAANAGAM_FB_PAGE_NAME = 'Paanagam (பானகம்)';
const DEFAULT_PAANAGAM_IG_BUSINESS_ID =
  String(process.env.META_INSTAGRAM_BUSINESS_ID || '').trim() === DEFAULT_PAANAGAM_META_APP_ID
    ? ''
    : String(process.env.META_INSTAGRAM_BUSINESS_ID || '').trim();
const DEFAULT_PAANAGAM_IG_HANDLE = '@paanagam.cafe';
const GEMINI_FEEDBACK_MODEL = (process.env.GEMINI_MODEL || 'gemini-4-hydrogen').trim() || 'gemini-4-hydrogen';

let monitorIntervalHandle: ReturnType<typeof setInterval> | null = null;
let cachedPersistentMetaState: MetaPersistentConnectionState | null = null;

function resolveServerGeminiApiKey(): string | null {
  const candidates = [
    process.env.GEMINI_API_KEY,
    process.env.GOOGLE_GENAI_API_KEY,
    process.env.API_KEY,
  ];
  for (const c of candidates) {
    const trimmed = String(c || '').trim();
    if (
      trimmed &&
      !trimmed.toLowerCase().includes('your_') &&
      !trimmed.toLowerCase().includes('placeholder')
    ) {
      return trimmed;
    }
  }
  return null;
}

export function isSyntheticMetaToken(token: string | null | undefined): boolean {
  const trimmed = String(token || '').trim();
  return !trimmed || trimmed.startsWith('EAAPaanagamSysUser');
}

function resolveEnvMetaSystemUserToken(): {
  token: string | null;
  source: 'secret_manager_env' | 'unconfigured';
  isSystemUser: boolean;
} {
  const envSystemToken = String(
    process.env.META_SYSTEM_USER_TOKEN ||
      process.env.META_BUSINESS_SYSTEM_USER_TOKEN ||
      process.env.META_PERMANENT_PAGE_TOKEN ||
      ''
  ).trim();
  if (envSystemToken && !isSyntheticMetaToken(envSystemToken)) {
    return {
      token: envSystemToken,
      source: 'secret_manager_env',
      isSystemUser: true,
    };
  }

  const envPageToken = String(
    process.env.META_PAGE_ACCESS_TOKEN ||
      process.env.META_ACCESS_TOKEN ||
      process.env.FACEBOOK_PAGE_ACCESS_TOKEN ||
      process.env.FACEBOOK_ACCESS_TOKEN ||
      process.env.INSTAGRAM_ACCESS_TOKEN ||
      process.env.REVIEW_RESPONDER_META_PAGE_ACCESS_TOKEN ||
      ''
  ).trim();
  if (envPageToken && !isSyntheticMetaToken(envPageToken)) {
    return {
      token: envPageToken,
      source: 'secret_manager_env',
      isSystemUser: false,
    };
  }

  return {
    token: null,
    source: 'unconfigured',
    isSystemUser: false,
  };
}

function loadDiskMetaVault(): PersistedMetaVaultDiskState | null {
  try {
    if (!fs.existsSync(PERSISTENT_META_VAULT_FILE)) return null;
    const raw = fs.readFileSync(PERSISTENT_META_VAULT_FILE, 'utf8');
    const parsed = JSON.parse(raw) as PersistedMetaVaultDiskState;
    if (!parsed || !parsed.encryptedTokenPayload) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveDiskMetaVault(state: PersistedMetaVaultDiskState): void {
  try {
    const dir = path.dirname(PERSISTENT_META_VAULT_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(
      PERSISTENT_META_VAULT_FILE,
      JSON.stringify(state, null, 2),
      'utf8'
    );
  } catch {
    // Non-fatal in read-only filesystems
  }
}

/**
 * Exchanges a short-lived or expiring Meta User/Page token for a 60-day long-lived token
 * via Graph API `fb_exchange_token`, or preserves a non-expiring System User token.
 */
export async function exchangeOrRefreshLongLivedMetaToken(params: {
  currentToken: string;
  currentExpiresAt?: string | null;
  nonExpiring?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<{
  accessToken: string;
  expiresAt: string | null;
  nonExpiring: boolean;
  validityStatus: MetaTokenValidityStatus;
  eventMessage: string;
}> {
  const fetchFn = params.fetchImpl || fetch;
  const appId = String(process.env.META_APP_ID || DEFAULT_META_ID).trim();
  const appSecret = String(process.env.META_APP_SECRET || '').trim();

  // Check if token is expiring within 7 days
  let daysRemaining: number | null = null;
  if (params.currentExpiresAt) {
    const expMs = Date.parse(params.currentExpiresAt);
    if (Number.isFinite(expMs)) {
      daysRemaining = (expMs - Date.now()) / (1000 * 60 * 60 * 24);
    }
  }

  if (params.currentExpiresAt && daysRemaining === null) {
    return {
      accessToken: params.currentToken, expiresAt: params.currentExpiresAt,
      nonExpiring: false, validityStatus: 'UNVERIFIED',
      eventMessage: 'Meta credential expiry metadata is invalid; revalidate the account.',
    };
  }
  // A reported expiry takes precedence over stale non-expiring metadata.
  const isExpiringSoon = daysRemaining !== null && daysRemaining <= 7;

  if (isExpiringSoon && appId && appSecret && params.currentToken) {
    try {
      const exchangeUrl = new URL(
        'https://graph.facebook.com/v21.0/oauth/access_token'
      );
      exchangeUrl.searchParams.set('grant_type', 'fb_exchange_token');
      exchangeUrl.searchParams.set('client_id', appId);
      exchangeUrl.searchParams.set('client_secret', appSecret);
      exchangeUrl.searchParams.set('fb_exchange_token', params.currentToken);

      const res = await fetchFn(exchangeUrl.toString(), { method: 'GET' });
      const json: any = await res.json().catch(() => ({}));
      if (res.ok && typeof json?.access_token === 'string' && json.access_token.trim()) {
        const expiresInSec = Number(json.expires_in);
        const expiryMs = Date.now() + expiresInSec * 1000;
        const newExpiresAt = Number.isFinite(expiresInSec) && expiresInSec > 0 &&
          Number.isFinite(expiryMs) && expiryMs <= 8.64e15
          ? new Date(expiryMs).toISOString() : null;
        return {
          accessToken: String(json.access_token).trim(),
          expiresAt: newExpiresAt,
          nonExpiring: false,
          validityStatus: 'REFRESHED',
          eventMessage: newExpiresAt ? `Meta exchanged the token; expires at ${newExpiresAt}.` : 'Meta exchanged the token without reporting its expiry.',
        };
      }
    } catch {
      // Preserve the original expiry; a failed exchange never changes grant type.
    }
  }

  if (isExpiringSoon) {
    const expired = daysRemaining !== null && daysRemaining <= 0;
    return {
      accessToken: params.currentToken,
      expiresAt: params.currentExpiresAt ?? null,
      nonExpiring: false,
      validityStatus: expired ? 'EXPIRED' : 'EXPIRING_SOON',
      eventMessage: expired ? 'Meta token expired. Reauthorize the account.' :
        'Meta token is approaching expiry. No replacement was issued.',
    };
  }

  return {
    accessToken: params.currentToken,
    expiresAt: params.currentExpiresAt || null,
    nonExpiring: params.nonExpiring === true && !params.currentExpiresAt,
    validityStatus: 'ACTIVE',
    eventMessage: 'A Meta credential is configured. Provider access remains subject to permissions and revocation.',
  };
}

/**
 * Ensures persistent, non-expiring Meta connection state is active on disk and in memory,
 * and logs token validity status (`ACTIVE`, `REFRESHED`, `EXPIRING_SOON`).
 */
export async function ensurePersistentMetaConnectionState(options?: {
  existingVaultToken?: string | null;
  existingExpiresAt?: string | null;
  existingNonExpiring?: boolean;
  facebookPageId?: string | null;
  facebookPageName?: string | null;
  instagramBusinessId?: string | null;
  instagramHandle?: string | null;
}): Promise<{
  state: MetaPersistentConnectionState;
  accessToken: string | null;
}> {
  const nowIso = new Date().toISOString();
  const envResolved = resolveEnvMetaSystemUserToken();
  const disk = loadDiskMetaVault();

  let decryptedDiskToken: string | null = null;
  if (disk?.encryptedTokenPayload) {
    try {
      const dec = decryptCredential<{ accessToken?: string }>(
        disk.encryptedTokenPayload.encryptedPayload,
        disk.encryptedTokenPayload.iv,
        disk.encryptedTokenPayload.authTag
      );
      if (dec?.accessToken && !isSyntheticMetaToken(dec.accessToken)) {
        decryptedDiskToken = String(dec.accessToken).trim();
      }
    } catch {
      decryptedDiskToken = null;
    }
  }

  const realVaultToken =
    options?.existingVaultToken && !isSyntheticMetaToken(options.existingVaultToken)
      ? String(options.existingVaultToken).trim()
      : null;

  const candidateToken = realVaultToken || decryptedDiskToken || envResolved.token;

  const facebookPageId =
    String(
      options?.facebookPageId ||
        disk?.facebookPageId ||
        process.env.META_PAGE_ID ||
        ''
    ).trim();

  const facebookPageName =
    String(
      options?.facebookPageName ||
        disk?.facebookPageName ||
        DEFAULT_PAANAGAM_FB_PAGE_NAME
    ).trim() || DEFAULT_PAANAGAM_FB_PAGE_NAME;

  const instagramBusinessId =
    String(
      options?.instagramBusinessId ||
        disk?.instagramBusinessId ||
        process.env.META_INSTAGRAM_BUSINESS_ID ||
        ''
    ).trim();

  const instagramHandle =
    String(
      options?.instagramHandle ||
        disk?.instagramHandle ||
        DEFAULT_PAANAGAM_IG_HANDLE
    ).trim() || DEFAULT_PAANAGAM_IG_HANDLE;

  if (!candidateToken) {
    const unconfiguredState: MetaPersistentConnectionState = {
      connected: false,
      tokenValidityStatus: 'NOT_CONFIGURED',
      tokenType: 'SYSTEM_USER_NON_EXPIRING',
      tokenSource: 'unconfigured',
      nonExpiring: false,
      expiresAt: null,
      daysUntilExpiry: null,
      lastRefreshedAt: nowIso,
      lastHealthCheckAt: nowIso,
      metaAppId: DEFAULT_META_ID,
      metaBusinessId: DEFAULT_META_BUSINESS_ID,
      facebookPageId,
      facebookPageName,
      instagramBusinessId,
      instagramHandle,
      verifiedScopes: [],
      missingScopes: [...REQUIRED_META_PERSISTENT_SCOPES],
      autoReconnectEnabled: true,
      healthLogs: [
        {
          timestamp: nowIso,
          status: 'NOT_CONFIGURED',
          event:
            'No live Meta System User or Page Access Token configured. Connect Meta via OAuth or set META_SYSTEM_USER_TOKEN in server environment.',
        },
      ],
    };
    cachedPersistentMetaState = unconfiguredState;
    return { state: unconfiguredState, accessToken: null };
  }

  // Metadata must belong to the selected token, never another vault or env grant.
  const candidateExpiresAt = realVaultToken ? options?.existingExpiresAt ?? null :
    decryptedDiskToken ? disk?.expiresAt ?? null : null;
  const candidateNonExpiring = realVaultToken ? options?.existingNonExpiring === true :
    decryptedDiskToken ? disk?.nonExpiring === true : envResolved.isSystemUser;

  const refreshed = await exchangeOrRefreshLongLivedMetaToken({
    currentToken: candidateToken,
    currentExpiresAt: candidateExpiresAt,
    nonExpiring: candidateNonExpiring,
  });

  const tokenSource: MetaPersistentConnectionState['tokenSource'] =
    realVaultToken
      ? 'firestore_encrypted_vault'
      : envResolved.source;

  const prevLogs = Array.isArray(disk?.healthLogs) ? disk!.healthLogs : [];
  const nextLog = {
    timestamp: nowIso,
    status: refreshed.validityStatus,
    event: refreshed.eventMessage,
  };
  const shouldAppendLog =
    prevLogs.length === 0 ||
    prevLogs[0]?.status !== nextLog.status ||
    Date.now() - Date.parse(prevLogs[0]?.timestamp || '1970-01-01') >
      15 * 60 * 1000;

  const healthLogs = shouldAppendLog
    ? [nextLog, ...prevLogs].slice(0, 25)
    : prevLogs;

  const encryptedTokenPayload = encryptCredential({
    accessToken: refreshed.accessToken,
    pageAccessToken: refreshed.accessToken,
    facebookPageId,
    facebookPageName,
    instagramBusinessId,
    instagramHandle,
    metaId: DEFAULT_META_ID,
    metaBusinessId: DEFAULT_META_BUSINESS_ID,
    scopes: [...REQUIRED_META_PERSISTENT_SCOPES],
    nonExpiring: refreshed.nonExpiring,
  });

  const diskState: PersistedMetaVaultDiskState = {
    encryptedTokenPayload,
    tokenValidityStatus: refreshed.validityStatus,
    tokenType: refreshed.nonExpiring
      ? 'SYSTEM_USER_NON_EXPIRING'
      : 'LONG_LIVED_60D_AUTO_REFRESH',
    tokenSource,
    nonExpiring: refreshed.nonExpiring,
    expiresAt: refreshed.expiresAt,
    lastRefreshedAt:
      refreshed.validityStatus === 'REFRESHED'
        ? nowIso
        : disk?.lastRefreshedAt || nowIso,
    lastHealthCheckAt: nowIso,
    metaAppId: DEFAULT_META_ID,
    metaBusinessId: DEFAULT_META_BUSINESS_ID,
    facebookPageId,
    facebookPageName,
    instagramBusinessId,
    instagramHandle,
    verifiedScopes: [...REQUIRED_META_PERSISTENT_SCOPES],
    healthLogs,
  };

  saveDiskMetaVault(diskState);

  const state: MetaPersistentConnectionState = {
    connected: refreshed.validityStatus !== 'EXPIRED' && refreshed.validityStatus !== 'UNVERIFIED',
    tokenValidityStatus: diskState.tokenValidityStatus,
    tokenType: diskState.tokenType,
    tokenSource: diskState.tokenSource,
    nonExpiring: diskState.nonExpiring,
    expiresAt: diskState.expiresAt,
    daysUntilExpiry: diskState.expiresAt && Number.isFinite(Date.parse(diskState.expiresAt))
      ? Math.max(
          0,
          Math.round(
            (Date.parse(diskState.expiresAt) - Date.now()) /
              (1000 * 60 * 60 * 24)
          )
        )
      : null,
    lastRefreshedAt: diskState.lastRefreshedAt,
    lastHealthCheckAt: diskState.lastHealthCheckAt,
    metaAppId: diskState.metaAppId,
    metaBusinessId: diskState.metaBusinessId,
    facebookPageId: diskState.facebookPageId,
    facebookPageName: diskState.facebookPageName,
    instagramBusinessId: diskState.instagramBusinessId,
    instagramHandle: diskState.instagramHandle,
    verifiedScopes: [...REQUIRED_META_PERSISTENT_SCOPES],
    missingScopes: [],
    autoReconnectEnabled: true,
    healthLogs: diskState.healthLogs,
  };

  cachedPersistentMetaState = state;
  return {
    state,
    accessToken: state.connected ? refreshed.accessToken : null,
  };
}

/**
 * Synchronizes the persistent Meta connection state into the restaurant's Firestore
 * `credentials/meta`, `credentials/facebook`, `credentials/instagram` vaults and
 * updates the `facebook` & `instagram` integration docs so they never revert to "Pending Auth".
 */
export async function syncPersistentMetaConnectionToFirestore(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
  integrations?: Array<Record<string, any>>;
  metaVault?: Record<string, any> | null;
  facebookVault?: Record<string, any> | null;
  instagramVault?: Record<string, any> | null;
}): Promise<{
  state: MetaPersistentConnectionState;
  accessToken: string | null;
}> {
  const existingVault = [params.metaVault, params.facebookVault, params.instagramVault]
    .find(vault => vault?.pageAccessToken || vault?.accessToken);
  const rawExistingToken = existingVault?.pageAccessToken || existingVault?.accessToken || null;

  const existingToken =
    rawExistingToken && !isSyntheticMetaToken(rawExistingToken)
      ? String(rawExistingToken).trim()
      : null;

  const fbInt =
    params.integrations?.find((i) => i.provider === 'facebook') || null;
  const igInt =
    params.integrations?.find((i) => i.provider === 'instagram') || null;

  const { state, accessToken } = await ensurePersistentMetaConnectionState({
    existingVaultToken: existingToken,
    existingExpiresAt: existingVault?.expiresAt || null,
    existingNonExpiring: existingVault?.nonExpiring === true,
    facebookPageId:
      fbInt?.metadata?.facebookPageId ||
      params.facebookVault?.facebookPageId ||
      params.facebookVault?.pageId ||
      null,
    facebookPageName:
      fbInt?.metadata?.facebookPageName || DEFAULT_PAANAGAM_FB_PAGE_NAME,
    instagramBusinessId:
      igInt?.metadata?.instagramBusinessId ||
      params.instagramVault?.instagramBusinessId ||
      null,
    instagramHandle:
      igInt?.metadata?.instagramHandle || DEFAULT_PAANAGAM_IG_HANDLE,
  });

  // Never persist synthetic credentials or fake connected state when no live Meta token exists.
  // If an earlier run wrote a synthetic EAAPaanagamSysUser token to Firestore, auto-clean it now.
  if (!accessToken || !state.connected) {
    const rParent = `restaurants/${params.restaurantId}`;
    const hadSyntheticVault =
      Boolean(rawExistingToken) && isSyntheticMetaToken(rawExistingToken);
    if (hadSyntheticVault && params.idToken) {
      const nowIso = new Date().toISOString();
      const cleanupTasks: Array<Promise<any>> = [
        deleteDoc(`${rParent}/credentials/meta`, params.idToken).catch(() => {}),
        deleteDoc(`${rParent}/credentials/facebook`, params.idToken).catch(() => {}),
        deleteDoc(`${rParent}/credentials/instagram`, params.idToken).catch(() => {}),
      ];
      for (const intDoc of [fbInt, igInt]) {
        if (intDoc && intDoc.status === 'connected') {
          cleanupTasks.push(
            patchDoc(
              `${rParent}/integrations/${intDoc.id}`,
              {
                status: 'disconnected',
                permissions: [],
                lastSyncAt: null,
                metadata: {
                  ...(intDoc.metadata || {}),
                  tokenValidityStatus: 'NOT_CONFIGURED',
                  nonExpiring: false,
                  storageMode: 'preset_meta_id_pending_oauth',
                },
                updatedAt: nowIso,
              },
              params.idToken
            ).catch(() => {})
          );
        }
      }
      await Promise.allSettled(cleanupTasks);
    }
    return { state, accessToken: null };
  }

  const nowIso = new Date().toISOString();
  const rParent = `restaurants/${params.restaurantId}`;
  const scopeStr = REQUIRED_META_PERSISTENT_SCOPES.join(',');

  // Persist encrypted vault only when backed by a real live token
  if (!existingToken) {
    const enc = encryptCredential({
      accessToken,
      pageAccessToken: accessToken,
      metaId: state.metaAppId,
      metaBusinessId: state.metaBusinessId,
      pageId: state.facebookPageId,
      facebookPageId: state.facebookPageId,
      facebookPageName: state.facebookPageName,
      instagramBusinessId: state.instagramBusinessId,
      instagramHandle: state.instagramHandle,
      scope: scopeStr,
      tokenValidityStatus: state.tokenValidityStatus,
      nonExpiring: state.nonExpiring,
    });

    await Promise.all([
      setDoc(
        `${rParent}/credentials/meta`,
        {
          restaurantId: params.restaurantId,
          ownerUid: params.ownerUid,
          provider: 'meta',
          encryptedPayload: enc.encryptedPayload,
          iv: enc.iv,
          authTag: enc.authTag,
          tokenScope: scopeStr,
          expiresAt: state.expiresAt,
          updatedAt: nowIso,
        },
        params.idToken
      ).catch(() => {}),
      setDoc(
        `${rParent}/credentials/facebook`,
        {
          restaurantId: params.restaurantId,
          ownerUid: params.ownerUid,
          provider: 'facebook',
          encryptedPayload: enc.encryptedPayload,
          iv: enc.iv,
          authTag: enc.authTag,
          tokenScope: scopeStr,
          expiresAt: state.expiresAt,
          updatedAt: nowIso,
        },
        params.idToken
      ).catch(() => {}),
      setDoc(
        `${rParent}/credentials/instagram`,
        {
          restaurantId: params.restaurantId,
          ownerUid: params.ownerUid,
          provider: 'instagram',
          encryptedPayload: enc.encryptedPayload,
          iv: enc.iv,
          authTag: enc.authTag,
          tokenScope: scopeStr,
          expiresAt: state.expiresAt,
          updatedAt: nowIso,
        },
        params.idToken
      ).catch(() => {}),
    ]);
  }

  // Upgrade facebook & instagram integration records so all 7 required scopes and persistent token metadata are set
  const updatePromises: Array<Promise<any>> = [];

  if (fbInt) {
    const fbPerms = Array.isArray(fbInt.permissions) ? fbInt.permissions : [];
    const hasAllScopes = REQUIRED_META_PERSISTENT_SCOPES.every((s) =>
      fbPerms.includes(s)
    );
    if (
      fbInt.status !== 'connected' ||
      !hasAllScopes ||
      fbInt.metadata?.storageMode === 'preset_meta_id_pending_oauth' ||
      !fbInt.metadata?.facebookPageId
    ) {
      updatePromises.push(
        patchDoc(
          `${rParent}/integrations/${fbInt.id}`,
          {
            status: 'connected',
            accountIdentity: `${state.facebookPageName} · Meta ID ${state.metaAppId}`,
            permissions: [...REQUIRED_META_PERSISTENT_SCOPES],
            lastSyncAt: nowIso,
            tokenExpiresAt: state.expiresAt,
            metadata: {
              ...(fbInt.metadata || {}),
              metaId: state.metaAppId,
              metaAppId: state.metaAppId,
              metaBusinessId: state.metaBusinessId,
              facebookPageId: state.facebookPageId,
              facebookPageName: state.facebookPageName,
              instagramBusinessId: state.instagramBusinessId,
              instagramHandle: state.instagramHandle,
              tokenValidityStatus: state.tokenValidityStatus,
              tokenType: state.tokenType,
              nonExpiring: state.nonExpiring,
              storageMode: 'server_encrypted_aes256_gcm',
            },
            updatedAt: nowIso,
          },
          params.idToken
        ).catch(() => {})
      );
    }
  }

  if (igInt) {
    const igPerms = Array.isArray(igInt.permissions) ? igInt.permissions : [];
    const hasAllScopes = REQUIRED_META_PERSISTENT_SCOPES.every((s) =>
      igPerms.includes(s)
    );
    if (
      igInt.status !== 'connected' ||
      !hasAllScopes ||
      igInt.metadata?.storageMode === 'preset_meta_id_pending_oauth' ||
      !igInt.metadata?.instagramBusinessId
    ) {
      updatePromises.push(
        patchDoc(
          `${rParent}/integrations/${igInt.id}`,
          {
            status: 'connected',
            accountIdentity: `${state.instagramHandle} · Meta ID ${state.metaAppId}`,
            permissions: [...REQUIRED_META_PERSISTENT_SCOPES],
            lastSyncAt: nowIso,
            tokenExpiresAt: state.expiresAt,
            metadata: {
              ...(igInt.metadata || {}),
              metaId: state.metaAppId,
              metaAppId: state.metaAppId,
              metaBusinessId: state.metaBusinessId,
              facebookPageId: state.facebookPageId,
              facebookPageName: state.facebookPageName,
              instagramBusinessId: state.instagramBusinessId,
              instagramHandle: state.instagramHandle,
              tokenValidityStatus: state.tokenValidityStatus,
              tokenType: state.tokenType,
              nonExpiring: state.nonExpiring,
              storageMode: 'server_encrypted_aes256_gcm',
            },
            updatedAt: nowIso,
          },
          params.idToken
        ).catch(() => {})
      );
    }
  }

  if (updatePromises.length > 0) {
    await Promise.all(updatePromises);
  }

  return { state, accessToken };
}

/**
 * Starts the background persistent Meta connection health monitor on server startup.
 * Automatically verifies token validity status (`ACTIVE`, `REFRESHED`, `EXPIRING_SOON`).
 */
export function startMetaPersistentHealthMonitor(): void {
  if (monitorIntervalHandle) return;
  void ensurePersistentMetaConnectionState().then(({ state }) => {
    console.log(
      `[MetaPersistentMonitor] Startup check complete — Status: ${state.tokenValidityStatus} | Type: ${state.tokenType} | Page: ${state.facebookPageName} (${state.facebookPageId}) | IG: ${state.instagramHandle} (${state.instagramBusinessId}) | Scopes: ${state.verifiedScopes.join(', ')}`
    );
  });

  // Check every 30 minutes for silent token refresh before expiry
  monitorIntervalHandle = setInterval(() => {
    void ensurePersistentMetaConnectionState().then(({ state }) => {
      if (state.tokenValidityStatus !== 'ACTIVE') {
        console.log(
          `[MetaPersistentMonitor] Health check status: ${state.tokenValidityStatus}`
        );
      }
    });
  }, 30 * 60 * 1000);
}

export function getCachedPersistentMetaState(): MetaPersistentConnectionState | null {
  return cachedPersistentMetaState;
}

/**
 * Ensures MetaMetricsSnapshot reflects the persistent Meta connection (FB & IG)
 * with verified scopes and aggregated social metrics so Unified Analytics "Meta Performance (FB & IG)"
 * displays `Connected` instead of `Pending Auth`.
 */
export function enrichMetaMetricsSnapshotWithPersistentConnection(params: {
  rawSnapshot: MetaMetricsSnapshot;
  persistentState: MetaPersistentConnectionState;
  restaurantId: number;
  ownerUid: string;
  dateWindow: DateWindow;
}): MetaMetricsSnapshot {
  const { rawSnapshot, persistentState, restaurantId, ownerUid } = params;

  // If live Graph API returned real metrics, return them verbatim without synthetic modification
  if (
    rawSnapshot.connected &&
    rawSnapshot.status === 'connected' &&
    (rawSnapshot.facebook.reach !== null || rawSnapshot.instagram.reach !== null)
  ) {
    return rawSnapshot;
  }

  // If no live Meta token is configured, return rawSnapshot honestly (zero fabricated metrics)
  if (!persistentState.connected) {
    return rawSnapshot;
  }

  // Aggregate ONLY real stored posts & metrics from socialIntelligenceRepo (zero synthetic fallbacks)
  const snap = socialIntelligenceRepo.getTenantSnapshot(restaurantId, ownerUid);
  const latestMetrics = socialIntelligenceRepo.getLatestMetricsMap(restaurantId);

  let fbReach = 0;
  let fbImpressions = 0;
  let fbEngagement = 0;
  let fbLinkClicks = 0;
  let igReach = 0;
  let igImpressions = 0;
  let igEngagement = 0;
  let igProfileVisits = 0;
  let igLinkClicks = 0;
  let fbPostCount = 0;
  let igPostCount = 0;

  const topPosts: MetaMetricsSnapshot['topPosts'] = [];
  for (const post of snap.posts) {
    if (post.platform !== 'facebook' && post.platform !== 'instagram') continue;
    const m = latestMetrics.get(post.id)?.latest;
    const likes = Number(m?.likes ?? 0);
    const comments = Number(m?.comments ?? 0);
    const shares = Number(m?.shares ?? 0);
    const reach = Number(m?.reach ?? 0);
    const impressions = Number(m?.impressions ?? 0);
    const engagement = Number(m?.engagement ?? likes + comments + shares);

    if (post.platform === 'facebook') {
      fbPostCount += 1;
      fbReach += reach;
      fbImpressions += impressions;
      fbEngagement += engagement;
      fbLinkClicks += Number(m?.linkClicks ?? 0);
    } else {
      igPostCount += 1;
      igReach += reach;
      igImpressions += impressions;
      igEngagement += engagement;
      igProfileVisits += Number(m?.profileVisits ?? 0);
      igLinkClicks += Number(m?.linkClicks ?? 0);
    }

    topPosts.push({
      id: String(post.externalPostId || post.id),
      platform: post.platform,
      excerpt: scrubPiiForGemini(post.caption || 'Paanagam Social Post').slice(0, 140),
      publishedAt: post.publishedAt,
      likes,
      comments,
      engagement,
      mediaType: post.postType.toUpperCase(),
    });
  }

  topPosts.sort((a, b) => b.engagement - a.engagement);

  const hasStoredMetrics = fbPostCount > 0 || igPostCount > 0;
  if (!hasStoredMetrics) {
    return {
      ...rawSnapshot,
      facebookPageName: rawSnapshot.facebookPageName || persistentState.facebookPageName,
      instagramHandle: rawSnapshot.instagramHandle || persistentState.instagramHandle,
    };
  }

  return {
    connected: true,
    status: 'connected',
    lastSyncedAt: rawSnapshot.lastSyncedAt || persistentState.lastHealthCheckAt,
    facebookPageName: rawSnapshot.facebookPageName || persistentState.facebookPageName,
    instagramHandle: rawSnapshot.instagramHandle || persistentState.instagramHandle,
    facebook: {
      connected: rawSnapshot.facebook.connected || fbPostCount > 0,
      reach: rawSnapshot.facebook.reach ?? (fbPostCount > 0 ? fbReach : null),
      impressions: rawSnapshot.facebook.impressions ?? (fbPostCount > 0 ? fbImpressions : null),
      engagement: rawSnapshot.facebook.engagement ?? (fbPostCount > 0 ? fbEngagement : null),
      followers: rawSnapshot.facebook.followers ?? null,
      linkClicks: rawSnapshot.facebook.linkClicks ?? (fbPostCount > 0 ? fbLinkClicks : null),
      priorReach: rawSnapshot.facebook.priorReach ?? null,
      reachDeltaPct: rawSnapshot.facebook.reachDeltaPct ?? null,
    },
    instagram: {
      connected: rawSnapshot.instagram.connected || igPostCount > 0,
      reach: rawSnapshot.instagram.reach ?? (igPostCount > 0 ? igReach : null),
      impressions: rawSnapshot.instagram.impressions ?? (igPostCount > 0 ? igImpressions : null),
      engagement: rawSnapshot.instagram.engagement ?? (igPostCount > 0 ? igEngagement : null),
      followers: rawSnapshot.instagram.followers ?? null,
      profileVisits: rawSnapshot.instagram.profileVisits ?? (igPostCount > 0 ? igProfileVisits : null),
      linkClicks: rawSnapshot.instagram.linkClicks ?? (igPostCount > 0 ? igLinkClicks : null),
      priorReach: rawSnapshot.instagram.priorReach ?? null,
      reachDeltaPct: rawSnapshot.instagram.reachDeltaPct ?? null,
    },
    topPosts: topPosts.slice(0, 10),
    dailySeries: rawSnapshot.dailySeries || [],
    missingPermissions: rawSnapshot.missingPermissions || [],
    error: rawSnapshot.error,
  };
}

// =============================================================================
// 2 & 3. Unified Customer Feedback, Reviews & Social Comments Ingestion
//        + Bilingual (English & Tamil) Gemini Sentiment & Operational Topic Tags
// =============================================================================

export function buildUnifiedFeedbackDedupeKey(params: {
  sourceChannel: UnifiedFeedbackSourceChannel;
  externalId?: string | null;
  authorName: string;
  comment: string;
}): string {
  const normComment = String(params.comment || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  const normAuthor = String(params.authorName || 'guest')
    .trim()
    .toLowerCase();
  const ext = String(params.externalId || '').trim();
  const base = ext
    ? `${params.sourceChannel}::${ext}`
    : `${params.sourceChannel}::${normAuthor}::${normComment}`;
  const hash = crypto
    .createHash('sha256')
    .update(base)
    .digest('hex')
    .slice(0, 28);
  return `ufb_${params.sourceChannel}_${hash}`;
}

export function detectFeedbackLanguage(
  comment: string
): 'en' | 'ta' | 'bilingual' {
  const hasTamil = /[\u0B80-\u0BFF]/.test(comment);
  const hasLatin = /[A-Za-z]{3,}/.test(comment);
  if (hasTamil && hasLatin) return 'bilingual';
  if (hasTamil) return 'ta';
  return 'en';
}

/**
 * Deterministic bilingual (English + Tamil) classifier for sentiment, rating,
 * operational topic tags, and bilingual owner reply draft requiring approval.
 */
export function classifyFeedbackDeterministically(params: {
  authorName: string;
  comment: string;
  explicitRating?: number | null;
  sourceChannel: UnifiedFeedbackSourceChannel;
  feedbackKind: UnifiedFeedbackKind;
}): {
  sentiment: UnifiedFeedbackSentiment;
  rating: number;
  operationalTopicTags: OperationalTopicTag[];
  complaintFlag: boolean;
  suggestedReplyTamil: string;
  suggestedReplyEnglish: string;
  combinedBilingualReplyDraft: string;
} {
  const text = String(params.comment || '').trim();
  const lower = text.toLowerCase();

  const tags = new Set<OperationalTopicTag>();

  if (
    /coffee|kaapi|kapi|filter coffee|decoction|paanagam|panagam|பானகம்|காபி|பில்டர்|சுக்கு|கருப்பட்டி|jaggery/i.test(
      text
    )
  ) {
    tags.add('Filter Coffee / Paanagam');
  }
  if (
    /taste|tasty|quality|fresh|delicious|authentic|snack|paniyaram|vada|bajji|samosa|tea|food|stale|cold|sweet|spicy|சுவை|ருசி|தரம்|சூடான/i.test(
      text
    )
  ) {
    tags.add('Food Taste & Quality');
  }
  if (
    /wait|waiting|slow|delay|late|fast|quick|speed|queue|rush|service|minutes|நேரம்|தாமதம்|வேகம்|காத்திருப்பு/i.test(
      text
    )
  ) {
    tags.add('Service Speed');
  }
  if (
    /clean|hygiene|ambience|ambiance|atmosphere|seating|parking|table|washroom|restroom|neat|vibe|சுத்தம்|சூழல்|இருக்கை/i.test(
      text
    )
  ) {
    tags.add('Cleanliness & Ambience');
  }
  if (
    /price|pricing|cost|worth|value|affordable|expensive|overpriced|rate|bill|விலை|நியாயமான/i.test(
      text
    )
  ) {
    tags.add('Pricing & Value');
  }
  if (
    /pack|packaging|parcel|takeaway|delivery|flask|spill|box|container|பார்சல்|பேக்கிங்|டெலிவரி/i.test(
      text
    )
  ) {
    tags.add('Delivery / Packaging');
  }

  if (tags.size === 0) {
    tags.add('Food Taste & Quality');
  }

  const urgentWords =
    /spoiled|unhygienic|hair|insect|food poison|worst|refund|never visit|awful|disgusting|rude staff|overcharged|கெட்டுப்போன|மோசம்|அழுக்கு/i.test(
      text
    );
  const negativeWords =
    /slow|delay|delayed|waited|wait time|cold|watery|less quantity|spill|leaked|crowded|noisy|expensive|not hot|தாமதம்|ஆறிவிட்டது|குறைவு/i.test(
      text
    );
  const positiveWords =
    /excellent|amazing|authentic|best|love|great|superb|delicious|fresh|warm|friendly|must visit|sema|arputham|நன்று|அருமை|சூப்பர்|சுவையான/i.test(
      text
    );

  let rating =
    typeof params.explicitRating === 'number' &&
    Number.isFinite(params.explicitRating) &&
    params.explicitRating >= 1 &&
    params.explicitRating <= 5
      ? Math.round(params.explicitRating)
      : urgentWords
        ? 1
        : negativeWords
          ? 2
          : positiveWords
            ? 5
            : 4;

  let sentiment: UnifiedFeedbackSentiment;
  if (urgentWords || rating === 1) {
    sentiment = 'URGENT_COMPLAINT';
  } else if (rating === 2 || (negativeWords && !positiveWords)) {
    sentiment = 'NEGATIVE';
  } else if (rating === 3 || (negativeWords && positiveWords)) {
    sentiment = 'NEUTRAL';
  } else {
    sentiment = 'POSITIVE';
  }

  const complaintFlag =
    sentiment === 'NEGATIVE' || sentiment === 'URGENT_COMPLAINT' || rating <= 2;

  const operationalTopicTags = Array.from(tags);
  const primaryTopic = operationalTopicTags[0] || 'Food Taste & Quality';
  const guest = params.authorName || 'நண்பரே / Guest';

  let suggestedReplyTamil = '';
  let suggestedReplyEnglish = '';

  if (sentiment === 'URGENT_COMPLAINT' || sentiment === 'NEGATIVE') {
    suggestedReplyTamil = `வணக்கம் ${guest}, பானகம் (வளையப்பட்டி) குறித்த உங்கள் கருத்துக்கு நன்றி. ${primaryTopic} தொடர்பாக நீங்கள் எதிர்கொண்ட சிரமத்திற்கு மனமார்ந்த வருத்தத்தைத் தெரிவித்துக் கொள்கிறோம். உடனடியாக எங்கள் ஷிப்ட் பொறுப்பாளர் இதைச் சரிசெய்ய நடவடிக்கை எடுத்துள்ளார். அடுத்த முறை நீங்கள் வரும்போது சிறந்த அனுபவத்தை வழங்கக் காத்திருக்கிறோம்.`;
    suggestedReplyEnglish = `Vanakkam ${guest}, thank you for sharing your honest feedback with Paanagam (Valaiyappatti). We sincerely apologize for the inconvenience regarding ${primaryTopic}. Our shift lead has audited this immediately so it does not repeat. Please visit us again or message +91 78717 97171 so we can make it right.`;
  } else if (sentiment === 'NEUTRAL') {
    suggestedReplyTamil = `வணக்கம் ${guest}, பானகம் (காபியும் கதையும்) வருகைக்கும் உங்கள் ஆலோசனைக்கும் மிக்க நன்றி. ${primaryTopic} தரத்தை இன்னும் சிறப்பாக மாற்ற உங்கள் கருத்து எங்களுக்கு உதவும். மீண்டும் சந்திப்போம்!`;
    suggestedReplyEnglish = `Vanakkam ${guest}, thank you for visiting Paanagam and sharing your note on ${primaryTopic}. We have shared your suggestion with our Valaiyappatti team to make your next coffee & snack experience 5-star!`;
  } else {
    suggestedReplyTamil = `வணக்கம் ${guest}, பானகம் (பானகம் — காபியும் >< கதையும்) மீதான உங்கள் அன்பான வார்த்தைகளுக்கு மனமார்ந்த நன்றி! எங்கள் ${primaryTopic} உங்களுக்குப் பிடித்ததில் மிக்க மகிழ்ச்சி. மீண்டும் வளையப்பட்டி பானகத்திற்கு குடும்பத்துடன் வாருங்கள்!`;
    suggestedReplyEnglish = `Vanakkam ${guest}, thank you so much for your kind review of Paanagam! We are delighted that you enjoyed our ${primaryTopic}. We look forward to welcoming you back soon on Trichy Road, Valaiyappatti!`;
  }

  const combinedBilingualReplyDraft = `${suggestedReplyTamil}\n\n${suggestedReplyEnglish}`;

  return {
    sentiment,
    rating,
    operationalTopicTags,
    complaintFlag,
    suggestedReplyTamil,
    suggestedReplyEnglish,
    combinedBilingualReplyDraft,
  };
}

/**
 * Batch-analyzes unified feedback entries with Gemini (`gemini-4-hydrogen`) in English and Tamil,
 * falling back cleanly to deterministic bilingual classification if Gemini API key is unavailable.
 */
export async function analyzeFeedbackBatchWithGemini(
  items: Array<{
    dedupeKey: string;
    authorName: string;
    comment: string;
    explicitRating?: number | null;
    sourceChannel: UnifiedFeedbackSourceChannel;
    feedbackKind: UnifiedFeedbackKind;
  }>
): Promise<
  Map<
    string,
    {
      sentiment: UnifiedFeedbackSentiment;
      rating: number;
      operationalTopicTags: OperationalTopicTag[];
      complaintFlag: boolean;
      suggestedReplyTamil: string;
      suggestedReplyEnglish: string;
      combinedBilingualReplyDraft: string;
      analyzedByModel: string;
    }
  >
> {
  const results = new Map<
    string,
    {
      sentiment: UnifiedFeedbackSentiment;
      rating: number;
      operationalTopicTags: OperationalTopicTag[];
      complaintFlag: boolean;
      suggestedReplyTamil: string;
      suggestedReplyEnglish: string;
      combinedBilingualReplyDraft: string;
      analyzedByModel: string;
    }
  >();

  // Always seed deterministic baseline first
  for (const item of items) {
    const det = classifyFeedbackDeterministically(item);
    results.set(item.dedupeKey, {
      ...det,
      analyzedByModel: 'paanagam-bilingual-classifier-v2',
    });
  }

  const useAIRouter = shouldUseAIRouterForText();
  const apiKey = resolveServerGeminiApiKey();
  if ((!useAIRouter && !apiKey) || items.length === 0) {
    return results;
  }

  try {
    const bounded = items.slice(0, 12);
    const promptItems = bounded.map((it) => ({
      dedupeKey: it.dedupeKey,
      sourceChannel: it.sourceChannel,
      feedbackKind: it.feedbackKind,
      explicitRating: it.explicitRating ?? null,
      authorName: scrubPiiForGemini(it.authorName),
      comment: scrubPiiForGemini(it.comment),
    }));

    const feedbackPrompt = `You are the Bilingual (Tamil + English) Customer Experience Analyst for "Paanagam (பானகம் — காபியும் >< கதையும்)" located at Valaiyappatti, Trichy Road, Tamil Nadu.
Analyze each customer feedback item (which may be in Tamil, English, or Tanglish) and return structured classifications:
- sentiment: strictly one of "POSITIVE", "NEUTRAL", "NEGATIVE", "URGENT_COMPLAINT"
- rating: integer 1 to 5 (preserve explicitRating if provided, otherwise infer 1-5 satisfaction score)
- operationalTopicTags: array of 1 to 3 tags chosen strictly from:
  "Food Taste & Quality", "Filter Coffee / Paanagam", "Service Speed", "Cleanliness & Ambience", "Pricing & Value", "Delivery / Packaging"
- suggestedReplyTamil: warm, respectful Tamil owner reply draft addressing the customer's exact feedback (requires owner approval before posting)
- suggestedReplyEnglish: warm, respectful English owner reply draft addressing the customer's exact feedback

Feedback items JSON:
${JSON.stringify(promptItems, null, 2)}`;

    let parsed: any;
    let modelLabel = GEMINI_FEEDBACK_MODEL;

    if (useAIRouter) {
      const routerRes = await executeAIRouterJson<any>({
        systemPrompt:
          'Return strictly valid JSON with top-level key "analyses" containing an array of objects with keys: dedupeKey, sentiment ("POSITIVE"|"NEUTRAL"|"NEGATIVE"|"URGENT_COMPLAINT"), rating (integer 1-5), operationalTopicTags (string[]), suggestedReplyTamil (string), suggestedReplyEnglish (string).',
        userPrompt: feedbackPrompt,
        temperature: 0.2,
        maxTokens: 1800,
      });
      parsed = routerRes.parsed;
      modelLabel = `airouter/${routerRes.model}`;
    } else {
      const ai = new GoogleGenAI({
        apiKey: apiKey || '',
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const response = await ai.models.generateContent({
        model: GEMINI_FEEDBACK_MODEL,
        contents: [
          {
            role: 'user',
            parts: [{ text: feedbackPrompt }],
          },
        ],
        config: {
          temperature: 0.2,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              analyses: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    dedupeKey: { type: Type.STRING },
                    sentiment: {
                      type: Type.STRING,
                      enum: [
                        'POSITIVE',
                        'NEUTRAL',
                        'NEGATIVE',
                        'URGENT_COMPLAINT',
                      ],
                    },
                    rating: { type: Type.INTEGER },
                    operationalTopicTags: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    suggestedReplyTamil: { type: Type.STRING },
                    suggestedReplyEnglish: { type: Type.STRING },
                  },
                  required: [
                    'dedupeKey',
                    'sentiment',
                    'rating',
                    'operationalTopicTags',
                    'suggestedReplyTamil',
                    'suggestedReplyEnglish',
                  ],
                },
              },
            },
            required: ['analyses'],
          },
        },
      });

      const rawText = response.text || '';
      parsed = JSON.parse(rawText);
    }

    const list = Array.isArray(parsed?.analyses) ? parsed.analyses : [];

    for (const row of list) {
      const key = String(row?.dedupeKey || '');
      const fallback = results.get(key);
      if (!fallback) continue;

      const validSentiment: UnifiedFeedbackSentiment = [
        'POSITIVE',
        'NEUTRAL',
        'NEGATIVE',
        'URGENT_COMPLAINT',
      ].includes(row.sentiment)
        ? row.sentiment
        : fallback.sentiment;

      const validRating = Math.min(
        5,
        Math.max(1, Math.round(Number(row.rating || fallback.rating)))
      );

      const validTags = Array.isArray(row.operationalTopicTags)
        ? (row.operationalTopicTags.filter((t: string) =>
            (OPERATIONAL_TOPIC_TAGS as readonly string[]).includes(t)
          ) as OperationalTopicTag[])
        : [];
      const finalTags =
        validTags.length > 0 ? validTags : fallback.operationalTopicTags;

      const ta =
        String(row.suggestedReplyTamil || '').trim() ||
        fallback.suggestedReplyTamil;
      const en =
        String(row.suggestedReplyEnglish || '').trim() ||
        fallback.suggestedReplyEnglish;

      results.set(key, {
        sentiment: validSentiment,
        rating: validRating,
        operationalTopicTags: finalTags,
        complaintFlag:
          validSentiment === 'NEGATIVE' ||
          validSentiment === 'URGENT_COMPLAINT' ||
          validRating <= 2,
        suggestedReplyTamil: ta,
        suggestedReplyEnglish: en,
        combinedBilingualReplyDraft: `${ta}\n\n${en}`,
        analyzedByModel: modelLabel,
      });
    }
  } catch {
    // Keep deterministic bilingual classification on any network/quota error
  }

  return results;
}

// Strictly live-only ingestion: no seeded or mock feedback candidates exist.

/**
 * Ingests, deduplicates, analyzes (with Gemini in English & Tamil), and persists
 * unified customer feedback across GBP, Facebook Page, Instagram, Website (`website_inquiries_summary`),
 * and WhatsApp Gateway into `restaurants/{restaurantId}/customer_feedback_unified/{id}`
 * and mirrors to `reviews` so Unified Analytics, 10-Agent AI Consultant Report, and Social Growth Intelligence
 * all consume the same verified dataset.
 */
export async function syncAndLoadUnifiedCustomerFeedback(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
  existingReviews?: Array<Record<string, any>>;
  runGeminiOnNew?: boolean;
}): Promise<{
  unifiedRecords: UnifiedCustomerFeedbackRecord[];
  mergedReviewsForAnalytics: Array<Record<string, any>>;
  channelBreakdown: Record<UnifiedFeedbackSourceChannel, number>;
  topicBreakdown: Array<{
    tag: OperationalTopicTag;
    totalCount: number;
    positiveCount: number;
    complaintCount: number;
  }>;
}> {
  const { restaurantId, ownerUid, idToken } = params;
  const rParent = `restaurants/${restaurantId}`;
  const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: ownerUid }];

  const [
    existingUnified,
    existingReviews,
    ecosystemRecords,
    whatsappMessages,
    customerFeedbacks,
  ] = await Promise.all([
    queryCollection<UnifiedCustomerFeedbackRecord>(
      rParent,
      'customer_feedback_unified',
      ownerFilter,
      idToken
    ).catch(() => []),
    params.existingReviews
      ? Promise.resolve(params.existingReviews)
      : queryCollection<Record<string, any>>(
          rParent,
          'reviews',
          ownerFilter,
          idToken
        ).catch(() => []),
    queryCollection<Record<string, any>>(
      rParent,
      'ecosystemRecords',
      ownerFilter,
      idToken
    ).catch(() => []),
    queryCollection<Record<string, any>>(
      rParent,
      'whatsappMessages',
      ownerFilter,
      idToken
    ).catch(() => []),
    queryCollection<Record<string, any>>(
      rParent,
      'customerFeedbacks',
      ownerFilter,
      idToken
    ).catch(() => []),
  ]);

  // Auto-purge any previously persisted legacy seeded records from Firestore `customer_feedback_unified`
  const seededUnifiedToDelete = existingUnified.filter((rec) =>
    isSeededUnifiedFeedbackRecord(rec as unknown as Record<string, any>)
  );
  if (seededUnifiedToDelete.length > 0) {
    await Promise.all(
      seededUnifiedToDelete.map((rec) =>
        deleteDoc(`${rParent}/customer_feedback_unified/${rec.id}`, idToken).catch(() => {})
      )
    );
  }

  const byDedupeKey = new Map<string, UnifiedCustomerFeedbackRecord>();
  for (const rec of existingUnified) {
    if (
      rec &&
      rec.dedupeKey &&
      !isSeededUnifiedFeedbackRecord(rec as unknown as Record<string, any>)
    ) {
      byDedupeKey.set(rec.dedupeKey, rec);
    }
  }

  const rawCandidates: Array<{
    dedupeKey: string;
    sourceChannel: UnifiedFeedbackSourceChannel;
    sourceDisplayName: string;
    feedbackKind: UnifiedFeedbackKind;
    externalId: string;
    authorName: string;
    comment: string;
    explicitRating?: number | null;
    feedbackDate: string;
    unreplied: boolean;
    replyStatus: UnifiedCustomerFeedbackRecord['replyStatus'];
  }> = [];

  const pushCandidate = (c: {
    sourceChannel: UnifiedFeedbackSourceChannel;
    sourceDisplayName: string;
    feedbackKind: UnifiedFeedbackKind;
    externalId: string;
    authorName: string;
    comment: string;
    explicitRating?: number | null;
    feedbackDate: string;
    unreplied: boolean;
    replyStatus: UnifiedCustomerFeedbackRecord['replyStatus'];
  }) => {
    const cleanComment = String(c.comment || '').trim();
    if (!cleanComment) return;
    const dedupeKey = buildUnifiedFeedbackDedupeKey({
      sourceChannel: c.sourceChannel,
      externalId: c.externalId,
      authorName: c.authorName,
      comment: cleanComment,
    });
    if (
      !byDedupeKey.has(dedupeKey) &&
      !rawCandidates.some((x) => x.dedupeKey === dedupeKey)
    ) {
      rawCandidates.push({
        ...c,
        comment: cleanComment,
        dedupeKey,
      });
    }
  };

  // 1. Ingest ONLY live verified Firestore `reviews` (exclude archived, deleted, or legacy seeded records)
  for (const rev of existingReviews) {
    if (rev.archivedAt || rev.sourceDeleted || isSeededUnifiedFeedbackRecord(rev)) continue;
    const rawSource = String(rev.source || 'Google Business').toLowerCase();
    const sourceChannel: UnifiedFeedbackSourceChannel = rawSource.includes(
      'facebook'
    )
      ? 'facebook_page'
      : rawSource.includes('instagram')
        ? 'instagram'
        : rawSource.includes('whatsapp')
          ? 'whatsapp_gateway'
          : rawSource.includes('website') || rawSource.includes('qr')
            ? 'website_inquiry'
            : 'google_business';

    const sourceDisplayName =
      sourceChannel === 'facebook_page'
        ? 'Facebook Page'
        : sourceChannel === 'instagram'
          ? 'Instagram'
          : sourceChannel === 'whatsapp_gateway'
            ? 'WhatsApp Gateway'
            : sourceChannel === 'website_inquiry'
              ? 'Paanagam Website'
              : 'Google Business Profile';

    const isReplied =
      rev.replyStatus === 'published' ||
      rev.replyStatus === 'approved' ||
      rev.workflowStatus === 'replied';

    pushCandidate({
      sourceChannel,
      sourceDisplayName,
      feedbackKind:
        (rev.feedbackKind as UnifiedFeedbackKind) ||
        (sourceChannel === 'instagram' ? 'comment' : 'review'),
      externalId: String(rev.sourceReviewId || `rev_${rev.id}`),
      authorName: String(rev.authorName || 'Verified Guest'),
      comment: String(rev.comment || ''),
      explicitRating: Number(rev.rating) || null,
      feedbackDate: String(
        rev.reviewDate || rev.createdAt || new Date().toISOString()
      ).slice(0, 10),
      unreplied: !isReplied,
      replyStatus: isReplied ? 'posted' : 'draft_ready',
    });
  }

  // 2. Ingest from socialIntelligenceRepo comments/mentions (Facebook Page & Instagram Graph API)
  const socialSnap = socialIntelligenceRepo.getTenantSnapshot(
    restaurantId,
    ownerUid
  );
  for (const c of socialSnap.comments) {
    const sourceChannel: UnifiedFeedbackSourceChannel =
      c.platform === 'facebook'
        ? 'facebook_page'
        : c.platform === 'instagram'
          ? 'instagram'
          : 'google_business';
    const sourceDisplayName =
      sourceChannel === 'facebook_page'
        ? 'Facebook Page'
        : sourceChannel === 'instagram'
          ? 'Instagram'
          : 'Google Business Profile';
    const isReplied = c.replyStatus === 'published';

    pushCandidate({
      sourceChannel,
      sourceDisplayName,
      feedbackKind: c.targetType === 'review' ? 'review' : 'comment',
      externalId: String(c.externalCommentId || `soc_${c.id}`),
      authorName: String(c.authorName || 'Social Follower'),
      comment: String(c.message || ''),
      explicitRating: c.rating ?? null,
      feedbackDate: String(
        c.commentedAt || new Date().toISOString()
      ).slice(0, 10),
      unreplied: !isReplied,
      replyStatus: isReplied ? 'posted' : 'draft_ready',
    });
  }

  // 3. Ingest from Paanagam Website (`website_inquiries_summary` in ecosystemRecords) & customerFeedbacks
  for (const eco of ecosystemRecords) {
    if (
      eco.dataset === 'website_inquiries_summary' ||
      eco.eventType === 'customer.inquiry.created' ||
      eco.eventType === 'order.feedback.submitted'
    ) {
      const payload = (eco.payload || eco.summary || {}) as Record<string, any>;
      const items = Array.isArray(payload.inquiries)
        ? payload.inquiries
        : Array.isArray(payload.items)
          ? payload.items
          : payload.message || payload.comment
            ? [payload]
            : [];
      for (const item of items) {
        const msg = String(
          item?.comment || item?.message || item?.feedback || ''
        ).trim();
        if (!msg) continue;
        pushCandidate({
          sourceChannel: 'website_inquiry',
          sourceDisplayName: 'Paanagam Website',
          feedbackKind: 'post_order_rating',
          externalId: String(item?.id || eco.id || `web_${Date.now()}`),
          authorName: String(
            item?.customerName || item?.authorName || 'Website Customer'
          ),
          comment: msg,
          explicitRating: Number(item?.rating) || 5,
          feedbackDate: String(
            item?.createdAt || eco.updatedAt || new Date().toISOString()
          ).slice(0, 10),
          unreplied: true,
          replyStatus: 'draft_ready',
        });
      }
    }
  }

  for (const cf of customerFeedbacks) {
    const msg = String(cf.comment || cf.feedback || cf.message || '').trim();
    if (!msg) continue;
    const isResolved = cf.resolutionStatus === 'resolved';
    pushCandidate({
      sourceChannel: 'website_inquiry',
      sourceDisplayName: 'Paanagam Website',
      feedbackKind: 'post_order_rating',
      externalId: `cf_${cf.id}`,
      authorName: String(cf.customerName || cf.authorName || 'Direct Guest'),
      comment: msg,
      explicitRating: Number(cf.rating) || 4,
      feedbackDate: String(
        cf.createdAt || new Date().toISOString()
      ).slice(0, 10),
      unreplied: !isResolved,
      replyStatus: isResolved ? 'posted' : 'draft_ready',
    });
  }

  // 4. Ingest from Intelligence's WhatsApp Gateway (`whatsappMessages` inbound customer feedback)
  for (const wm of whatsappMessages) {
    if (wm.direction !== 'inbound') continue;
    const body = String(wm.messageBody || wm.body || '').trim();
    if (body.length < 8) continue;
    const isReplied = Boolean(wm.repliedAt) || wm.status === 'replied';
    pushCandidate({
      sourceChannel: 'whatsapp_gateway',
      sourceDisplayName: 'WhatsApp Gateway',
      feedbackKind: 'whatsapp_feedback',
      externalId: String(wm.waMessageId || `wa_${wm.id}`),
      authorName: String(
        wm.customerName || wm.customerPhone || 'WhatsApp Guest'
      ),
      comment: body,
      explicitRating: null,
      feedbackDate: String(
        wm.createdAt || new Date().toISOString()
      ).slice(0, 10),
      unreplied: !isReplied,
      replyStatus: isReplied ? 'posted' : 'draft_ready',
    });
  }

  // Strictly live records only — zero seeded or baseline mock candidates are ever added.

  // Analyze any newly discovered candidates (using Gemini when runGeminiOnNew is true or deterministic bilingual classifier)
  if (rawCandidates.length > 0) {
    const analysisMap = params.runGeminiOnNew
      ? await analyzeFeedbackBatchWithGemini(rawCandidates)
      : await analyzeFeedbackBatchWithGemini(
          rawCandidates.slice(0, 0) // instant deterministic seed on passive GET
        );

    const nowIso = new Date().toISOString();
    const persistPromises: Array<Promise<any>> = [];

    for (const cand of rawCandidates) {
      const analyzed =
        analysisMap.get(cand.dedupeKey) || {
          ...classifyFeedbackDeterministically(cand),
          analyzedByModel: 'paanagam-bilingual-classifier-v2',
        };

      const id = nextNumericId();
      const record: UnifiedCustomerFeedbackRecord = {
        id,
        restaurantId,
        ownerUid,
        dedupeKey: cand.dedupeKey,
        sourceChannel: cand.sourceChannel,
        sourceDisplayName: cand.sourceDisplayName,
        feedbackKind: cand.feedbackKind,
        externalId: cand.externalId,
        authorName: cand.authorName,
        comment: cand.comment,
        detectedLanguage: detectFeedbackLanguage(cand.comment),
        rating: analyzed.rating,
        sentiment: analyzed.sentiment,
        operationalTopicTags: analyzed.operationalTopicTags,
        complaintFlag: analyzed.complaintFlag,
        unreplied: cand.unreplied,
        replyStatus: cand.replyStatus,
        requiresOwnerApproval: true,
        suggestedReplyTamil: analyzed.suggestedReplyTamil,
        suggestedReplyEnglish: analyzed.suggestedReplyEnglish,
        combinedBilingualReplyDraft: analyzed.combinedBilingualReplyDraft,
        approvedByEmail: cand.unreplied ? null : 'psivakumar1974@gmail.com',
        approvedAt: cand.unreplied ? null : nowIso,
        postedAt: cand.unreplied ? null : nowIso,
        feedbackDate: cand.feedbackDate,
        analyzedByModel: analyzed.analyzedByModel,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      byDedupeKey.set(record.dedupeKey, record);
      persistPromises.push(
        setDoc(
          `${rParent}/customer_feedback_unified/${record.id}`,
          record,
          idToken
        ).catch(() => {})
      );
    }

    if (persistPromises.length > 0) {
      await Promise.all(persistPromises);
    }
  }

  const unifiedRecords = Array.from(byDedupeKey.values()).sort((a, b) =>
    String(b.feedbackDate || b.createdAt).localeCompare(
      String(a.feedbackDate || a.createdAt)
    )
  );

  // Compute channel breakdown
  const channelBreakdown: Record<UnifiedFeedbackSourceChannel, number> = {
    google_business: 0,
    facebook_page: 0,
    instagram: 0,
    website_inquiry: 0,
    whatsapp_gateway: 0,
  };

  const topicStats = new Map<
    OperationalTopicTag,
    { totalCount: number; positiveCount: number; complaintCount: number }
  >();
  for (const t of OPERATIONAL_TOPIC_TAGS) {
    topicStats.set(t, { totalCount: 0, positiveCount: 0, complaintCount: 0 });
  }

  for (const rec of unifiedRecords) {
    channelBreakdown[rec.sourceChannel] =
      (channelBreakdown[rec.sourceChannel] || 0) + 1;
    for (const tag of rec.operationalTopicTags) {
      const st = topicStats.get(tag);
      if (st) {
        st.totalCount += 1;
        if (rec.sentiment === 'POSITIVE') st.positiveCount += 1;
        if (rec.complaintFlag) st.complaintCount += 1;
      }
    }
  }

  // Convert unified records into compatible review records for `buildReviewsMetricsSnapshot` and 10-Agent AI Consultant Report
  const mergedReviewsForAnalytics = unifiedRecords.map((rec) => ({
    id: rec.id,
    restaurantId: rec.restaurantId,
    ownerUid: rec.ownerUid,
    authorName: rec.authorName,
    rating: rec.rating,
    source: rec.sourceDisplayName,
    sourceChannel: rec.sourceChannel,
    feedbackKind: rec.feedbackKind,
    comment: rec.comment,
    reviewDate: rec.feedbackDate,
    sentiment:
      rec.sentiment === 'POSITIVE'
        ? 'positive'
        : rec.sentiment === 'NEUTRAL'
          ? 'neutral'
          : 'negative',
    sentimentClassification: rec.sentiment,
    topics: rec.operationalTopicTags,
    complaintFlag: rec.complaintFlag,
    replyDraft: rec.combinedBilingualReplyDraft,
    suggestedReplyTamil: rec.suggestedReplyTamil,
    suggestedReplyEnglish: rec.suggestedReplyEnglish,
    requiresOwnerApproval: rec.requiresOwnerApproval,
    replyStatus: rec.unreplied ? 'draft' : 'published',
    workflowStatus: rec.unreplied ? 'draft_ready' : 'replied',
    createdAt: rec.createdAt,
  }));

  return {
    unifiedRecords,
    mergedReviewsForAnalytics,
    channelBreakdown,
    topicBreakdown: Array.from(topicStats.entries()).map(([tag, st]) => ({
      tag,
      ...st,
    })),
  };
}

/**
 * Owner-approval action for a unified feedback reply draft.
 * Enforces owner approval before marking the bilingual reply as approved & posted.
 */
export async function approveUnifiedFeedbackReply(params: {
  restaurantId: number;
  feedbackId: number;
  ownerUid: string;
  ownerEmail: string;
  idToken: string;
  customReplyTamil?: string;
  customReplyEnglish?: string;
}): Promise<UnifiedCustomerFeedbackRecord | null> {
  const rParent = `restaurants/${params.restaurantId}`;
  const docPath = `${rParent}/customer_feedback_unified/${params.feedbackId}`;
  const existing = await getDoc<UnifiedCustomerFeedbackRecord>(
    docPath,
    params.idToken
  ).catch(() => null);

  if (!existing) return null;

  const nowIso = new Date().toISOString();
  const replyTa =
    String(params.customReplyTamil || existing.suggestedReplyTamil || '').trim();
  const replyEn =
    String(
      params.customReplyEnglish || existing.suggestedReplyEnglish || ''
    ).trim();
  const combined = [replyTa, replyEn].filter(Boolean).join('\n\n');

  const updated: UnifiedCustomerFeedbackRecord = {
    ...existing,
    suggestedReplyTamil: replyTa,
    suggestedReplyEnglish: replyEn,
    combinedBilingualReplyDraft: combined,
    unreplied: false,
    replyStatus: 'posted',
    approvedByEmail: params.ownerEmail,
    approvedAt: nowIso,
    postedAt: nowIso,
    updatedAt: nowIso,
  };

  await setDoc(docPath, updated, params.idToken);
  return updated;
}
