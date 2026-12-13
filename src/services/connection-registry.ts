import { getDoc, queryCollection } from '../db/firestore-rest.ts';
import { decryptCredential } from '../lib/crypto.ts';
import type { CircuitBreakerStatus } from './self-healing-service.ts';
import { validateDistinctMetaIdentities } from './meta-identity-guard.ts';

/**
 * 10 canonical truthful connection states for Paanagam Intelligence.
 * Never fabricate CONNECTED_VERIFIED when credentials are missing, unverified, expired, or failing.
 */
export const CANONICAL_CONNECTION_STATES = [
  'NOT_CONFIGURED',
  'CONFIGURED_UNVERIFIED',
  'CONNECTED_VERIFIED',
  'PERMISSION_REQUIRED',
  'TOKEN_EXPIRED',
  'DEGRADED',
  'SYNCING',
  'OFFLINE',
  'DISCONNECTED',
  'UNKNOWN',
] as const;

export type CanonicalConnectionState = (typeof CANONICAL_CONNECTION_STATES)[number];

/**
 * 8 exact user-facing truthful connection statuses required across Intelligence UI & APIs.
 */
export const EXPLICIT_CONNECTION_DISPLAY_STATUSES = [
  'Not configured',
  'Verification pending',
  'Authentication failed',
  'Permission missing',
  'Connected — awaiting initial sync',
  'Connected — synchronized',
  'Degraded',
  'Reauthorization required',
] as const;

export type ExplicitConnectionDisplayStatus =
  (typeof EXPLICIT_CONNECTION_DISPLAY_STATUSES)[number];

/**
 * 9 independent status dimensions reported for every ecosystem app & external service.
 */
export interface IndependentConnectionDimensions {
  configuration: 'configured' | 'partial' | 'not_configured';
  authentication: 'authenticated' | 'failed' | 'expired' | 'unverified' | 'not_configured';
  apiPermissions: 'verified' | 'missing' | 'unverified' | 'not_applicable';
  endpointAvailability: 'reachable' | 'degraded' | 'unreachable' | 'untested';
  databaseAccess: 'verified' | 'permission_missing' | 'unconfigured' | 'not_applicable';
  lastSuccessfulSync: string | null;
  lastAcknowledgedEvent: string | null;
  tokenValidity: 'valid' | 'expiring_soon' | 'expired' | 'missing' | 'not_applicable';
  currentError: string | null;
}

/**
 * Backward-compatible 6-state summary mapped strictly from CanonicalConnectionState.
 */
export type LegacyConnectionState =
  | 'CONNECTED'
  | 'DISCONNECTED'
  | 'DEGRADED'
  | 'EXPIRED'
  | 'SYNCING'
  | 'ACTION_REQUIRED';

export type OperationalHealthStatus =
  | 'Healthy'
  | 'Recovering'
  | 'Degraded'
  | 'Action Required'
  | 'Not Configured'
  | 'Offline';

export type AuthStatusKind =
  | 'authenticated'
  | 'expired'
  | 'permission_required'
  | 'unverified'
  | 'unconfigured'
  | 'disconnected';

export type PermissionStatusKind = 'verified' | 'missing' | 'unknown' | 'not_applicable';
export type WebhookStatusKind = 'verified' | 'configured' | 'unconfigured' | 'failed' | 'not_applicable';

export type AuthoritativeProviderKey =
  | 'google_business_profile'
  | 'google_search_console'
  | 'google_drive_backup'
  | 'meta_facebook'
  | 'meta_instagram'
  | 'whatsapp_cloud_api'
  | 'gemini_ai'
  | 'airouter';

export type ProviderGroup = 'google' | 'meta' | 'whatsapp' | 'ai';

export interface AuthoritativeServiceRecord {
  provider: AuthoritativeProviderKey;
  providerGroup: ProviderGroup;
  label: string;
  tenantId: number | null;
  restaurantId: number;
  configured: boolean;
  canonicalState: CanonicalConnectionState;
  displayStatus: ExplicitConnectionDisplayStatus;
  dimensions: IndependentConnectionDimensions;
  state: LegacyConnectionState;
  authStatus: AuthStatusKind;
  operationalHealth: OperationalHealthStatus;
  permissionStatus: PermissionStatusKind;
  apiReachable: boolean | null;
  accountName: string | null;
  accountId: string | null;
  lastVerifiedAt: string | null;
  lastSyncedAt: string | null;
  tokenExpiresAt: string | null;
  tokenExpiryHint: string | null;
  webhookStatus: WebhookStatusKind;
  lastError: string | null;
  healthMessage: string;
  hideCredentialForm: boolean;
  canSyncNow: boolean;
  canTestConnection: boolean;
  canDisconnect: boolean;
  serverConfigured: boolean;
  circuitBreaker?: CircuitBreakerStatus;
  metadata?: Record<string, unknown>;
}

/**
 * Redacts API keys, OAuth tokens, Meta/WhatsApp tokens, and bearer credentials
 * so secrets can NEVER appear in connection diagnostics, UI banners, or audit logs.
 */
export function sanitizeSecretText(raw: unknown): string {
  const input = String(raw ?? '').trim();
  if (!input) return '';
  return input
    .replace(/Bearer\s+[A-Za-z0-9._\-~+/=]{12,}/gi, 'Bearer [REDACTED_TOKEN]')
    .replace(/EAA[A-Za-z0-9]{16,}/g, '[REDACTED_META_TOKEN]')
    .replace(/ya29\.[A-Za-z0-9._\-]{16,}/g, '[REDACTED_GOOGLE_TOKEN]')
    .replace(/1\/\/[A-Za-z0-9._\-]{16,}/g, '[REDACTED_REFRESH_TOKEN]')
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_API_KEY]')
    .replace(/sk-or-v1-[A-Za-z0-9\-_]{12,}/g, '[REDACTED_KEY]')
    .replace(/sk-[A-Za-z0-9\-_]{16,}/g, '[REDACTED_KEY]')
    .replace(/(access_token|refresh_token|client_secret|api_key|apiKey|password|secret|(?:hub[._-]|webhook[._-]?)?verify[._-]?token)=([^&\s]+)/gi, '$1=[REDACTED]')
    .slice(0, 400);
}

export function sanitizeConnectionError(raw: unknown): string | null {
  const cleaned = sanitizeSecretText(raw);
  return cleaned ? cleaned : null;
}

const SENSITIVE_META_KEY_RE =
  /(token|secret|password|apikey|api_key|authorization|cookie|private_key|encryptedpayload|authtag|credential)/i;

export function sanitizeAuditMetadata(input: unknown, depth = 0): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) || depth > 4) {
    return {};
  }
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
    if (SENSITIVE_META_KEY_RE.test(key)) {
      out[key] = '[REDACTED]';
    } else if (typeof val === 'string') {
      out[key] = sanitizeSecretText(val);
    } else if (val && typeof val === 'object' && !Array.isArray(val)) {
      out[key] = sanitizeAuditMetadata(val, depth + 1);
    } else if (Array.isArray(val)) {
      out[key] = val.slice(0, 20).map((item) =>
        typeof item === 'string'
          ? sanitizeSecretText(item)
          : item && typeof item === 'object'
            ? sanitizeAuditMetadata(item, depth + 1)
            : item
      );
    } else {
      out[key] = val;
    }
  }
  return out;
}

export function mapCanonicalToLegacyState(state: CanonicalConnectionState): LegacyConnectionState {
  switch (state) {
    case 'CONNECTED_VERIFIED':
      return 'CONNECTED';
    case 'TOKEN_EXPIRED':
      return 'EXPIRED';
    case 'PERMISSION_REQUIRED':
      return 'ACTION_REQUIRED';
    case 'DEGRADED':
    case 'OFFLINE':
      return 'DEGRADED';
    case 'SYNCING':
      return 'SYNCING';
    case 'NOT_CONFIGURED':
    case 'CONFIGURED_UNVERIFIED':
    case 'DISCONNECTED':
    case 'UNKNOWN':
    default:
      return 'DISCONNECTED';
  }
}

export function mapCanonicalToOperationalHealth(state: CanonicalConnectionState): OperationalHealthStatus {
  switch (state) {
    case 'CONNECTED_VERIFIED':
      return 'Healthy';
    case 'SYNCING':
      return 'Recovering';
    case 'DEGRADED':
      return 'Degraded';
    case 'OFFLINE':
      return 'Offline';
    case 'TOKEN_EXPIRED':
    case 'PERMISSION_REQUIRED':
    case 'CONFIGURED_UNVERIFIED':
    case 'DISCONNECTED':
    case 'UNKNOWN':
      return 'Action Required';
    case 'NOT_CONFIGURED':
    default:
      return 'Not Configured';
  }
}

export function mapCanonicalToAuthStatus(state: CanonicalConnectionState): AuthStatusKind {
  switch (state) {
    case 'CONNECTED_VERIFIED':
    case 'SYNCING':
    case 'DEGRADED':
      return 'authenticated';
    case 'TOKEN_EXPIRED':
      return 'expired';
    case 'PERMISSION_REQUIRED':
      return 'permission_required';
    case 'CONFIGURED_UNVERIFIED':
      return 'unverified';
    case 'DISCONNECTED':
    case 'OFFLINE':
    case 'UNKNOWN':
      return 'disconnected';
    case 'NOT_CONFIGURED':
    default:
      return 'unconfigured';
  }
}

export function deriveCanonicalConnectionState(params: {
  configured: boolean;
  verifiedLive: boolean;
  disconnectedExplicitly?: boolean;
  tokenExpiresAt?: string | null;
  tokenExpiredFlag?: boolean;
  permissionMissing?: boolean;
  syncing?: boolean;
  offline?: boolean;
  errorMessage?: string | null;
  circuitOpen?: boolean;
}): {
  canonicalState: CanonicalConnectionState;
  legacyState: LegacyConnectionState;
  operationalHealth: OperationalHealthStatus;
  authStatus: AuthStatusKind;
  permissionStatus: PermissionStatusKind;
  hideCredentialForm: boolean;
} {
  const errLower = String(params.errorMessage || '').toLowerCase();
  const isExpiredByDate =
    Boolean(params.tokenExpiresAt) &&
    !Number.isNaN(Date.parse(String(params.tokenExpiresAt))) &&
    Date.parse(String(params.tokenExpiresAt)) <= Date.now();
  const isExpiredByText =
    errLower.includes('expired') ||
    errLower.includes('invalid_grant') ||
    errLower.includes('token has been expired') ||
    errLower.includes('error validating access token') ||
    errLower.includes('code 190');
  const isPermByText =
    errLower.includes('permission') ||
    errLower.includes('insufficient') ||
    errLower.includes('unauthorized') ||
    errLower.includes('forbidden') ||
    errLower.includes('403') ||
    errLower.includes('scope') ||
    errLower.includes('oauth') && errLower.includes('denied');
  const isOfflineByText =
    errLower.includes('econnrefused') ||
    errLower.includes('enotfound') ||
    errLower.includes('etimedout') ||
    errLower.includes('network') ||
    errLower.includes('unreachable') ||
    errLower.includes('offline');

  let canonicalState: CanonicalConnectionState;

  if (!params.configured) {
    canonicalState = params.disconnectedExplicitly ? 'DISCONNECTED' : 'NOT_CONFIGURED';
  } else if (params.tokenExpiredFlag || isExpiredByDate || isExpiredByText) {
    canonicalState = 'TOKEN_EXPIRED';
  } else if (params.permissionMissing || isPermByText) {
    canonicalState = 'PERMISSION_REQUIRED';
  } else if (params.syncing) {
    canonicalState = 'SYNCING';
  } else if (params.offline || isOfflineByText) {
    canonicalState = 'OFFLINE';
  } else if (params.circuitOpen || Boolean(params.errorMessage)) {
    canonicalState = 'DEGRADED';
  } else if (params.verifiedLive) {
    canonicalState = 'CONNECTED_VERIFIED';
  } else {
    canonicalState = 'CONFIGURED_UNVERIFIED';
  }

  const permissionStatus: PermissionStatusKind =
    canonicalState === 'PERMISSION_REQUIRED'
      ? 'missing'
      : canonicalState === 'CONNECTED_VERIFIED'
        ? 'verified'
        : canonicalState === 'NOT_CONFIGURED'
          ? 'not_applicable'
          : 'unknown';

  return {
    canonicalState,
    legacyState: mapCanonicalToLegacyState(canonicalState),
    operationalHealth: mapCanonicalToOperationalHealth(canonicalState),
    authStatus: mapCanonicalToAuthStatus(canonicalState),
    permissionStatus,
    hideCredentialForm: canonicalState === 'CONNECTED_VERIFIED' || canonicalState === 'SYNCING',
  };
}

export function deriveDisplayStatusAndDimensions(params: {
  canonicalState: CanonicalConnectionState;
  configured: boolean;
  apiReachable: boolean | null;
  lastSyncedAt: string | null;
  lastAcknowledgedEvent?: string | null;
  tokenExpiresAt?: string | null;
  tokenRequired?: boolean;
  hasToken?: boolean;
  databaseAccess?: IndependentConnectionDimensions['databaseAccess'];
  lastError: string | null;
}): {
  displayStatus: ExplicitConnectionDisplayStatus;
  dimensions: IndependentConnectionDimensions;
} {
  const errLower = String(params.lastError || '').toLowerCase();
  const hasSync = Boolean(params.lastSyncedAt || params.lastAcknowledgedEvent);

  let displayStatus: ExplicitConnectionDisplayStatus;
  switch (params.canonicalState) {
    case 'NOT_CONFIGURED':
    case 'DISCONNECTED':
      displayStatus = 'Not configured';
      break;
    case 'CONFIGURED_UNVERIFIED':
    case 'UNKNOWN':
      displayStatus = 'Verification pending';
      break;
    case 'TOKEN_EXPIRED':
      displayStatus = 'Reauthorization required';
      break;
    case 'PERMISSION_REQUIRED':
      displayStatus =
        errLower.includes('401') || errLower.includes('auth') || errLower.includes('signature')
          ? 'Authentication failed'
          : 'Permission missing';
      break;
    case 'DEGRADED':
    case 'OFFLINE':
      displayStatus = 'Degraded';
      break;
    case 'SYNCING':
    case 'CONNECTED_VERIFIED':
      displayStatus = hasSync ? 'Connected — synchronized' : 'Connected — awaiting initial sync';
      break;
    default:
      displayStatus = 'Verification pending';
  }

  let tokenValidity: IndependentConnectionDimensions['tokenValidity'] = 'not_applicable';
  if (params.tokenRequired !== false) {
    if (!params.hasToken && params.canonicalState === 'NOT_CONFIGURED') {
      tokenValidity = 'missing';
    } else if (params.canonicalState === 'TOKEN_EXPIRED') {
      tokenValidity = 'expired';
    } else if (params.tokenExpiresAt) {
      const msLeft = Date.parse(params.tokenExpiresAt) - Date.now();
      if (!Number.isNaN(msLeft) && msLeft <= 0) tokenValidity = 'expired';
      else if (!Number.isNaN(msLeft) && msLeft < 72 * 3600 * 1000) tokenValidity = 'expiring_soon';
      else tokenValidity = 'valid';
    } else if (params.hasToken) {
      tokenValidity = 'valid';
    } else {
      tokenValidity = 'missing';
    }
  }

  const dimensions: IndependentConnectionDimensions = {
    configuration: params.configured ? 'configured' : 'not_configured',
    authentication:
      params.canonicalState === 'CONNECTED_VERIFIED' || params.canonicalState === 'SYNCING'
        ? 'authenticated'
        : params.canonicalState === 'TOKEN_EXPIRED'
          ? 'expired'
          : displayStatus === 'Authentication failed'
            ? 'failed'
            : params.configured
              ? 'unverified'
              : 'not_configured',
    apiPermissions:
      params.canonicalState === 'PERMISSION_REQUIRED'
        ? 'missing'
        : params.canonicalState === 'CONNECTED_VERIFIED' || params.canonicalState === 'SYNCING'
          ? 'verified'
          : params.configured
            ? 'unverified'
            : 'not_applicable',
    endpointAvailability:
      params.apiReachable === true
        ? 'reachable'
        : params.canonicalState === 'DEGRADED'
          ? 'degraded'
          : params.apiReachable === false || params.canonicalState === 'OFFLINE'
            ? 'unreachable'
            : 'untested',
    databaseAccess: params.databaseAccess || 'not_applicable',
    lastSuccessfulSync: params.lastSyncedAt || null,
    lastAcknowledgedEvent: params.lastAcknowledgedEvent || null,
    tokenValidity,
    currentError: params.lastError || null,
  };

  return { displayStatus, dimensions };
}

export interface ConnectionRegistryRawSources {
  restaurantId: number;
  organisationId?: number | null;
  restaurantDoc?: Record<string, any> | null;
  integrations?: Array<Record<string, any>>;
  gbpCred?: Record<string, any> | null;
  gbpSyncState?: Record<string, any> | null;
  metaCred?: Record<string, any> | null;
  metaCredDecrypted?: Record<string, any> | null;
  waCred?: Record<string, any> | null;
  waCredDecrypted?: Record<string, any> | null;
  aiRuns?: Array<Record<string, any>>;
  googleDriveConnected?: boolean;
  googleDriveEmail?: string | null;
  geminiApiKeyPresent?: boolean;
  airouterApiKeyPresent?: boolean;
  metaEnvTokenPresent?: boolean;
  whatsappEnvTokenPresent?: boolean;
  circuitBreakers?: Record<string, CircuitBreakerStatus>;
  nowIso?: string;
}

/**
 * Pure deterministic evaluator that derives the single authoritative connection registry
 * from actual Firestore integrations, encrypted credential vaults, sync states, and AI run logs.
 * Separated from Firestore I/O so both runtime routes and unit/integration tests share the exact logic.
 */
export function evaluateAuthoritativeConnectionRegistry(
  src: ConnectionRegistryRawSources
): AuthoritativeServiceRecord[] {
  const nowIso = src.nowIso || new Date().toISOString();
  const integrations = Array.isArray(src.integrations) ? src.integrations : [];
  const findIntegration = (provider: string) => {
    const matches = integrations.filter(
      (i) => String(i?.provider || '').toLowerCase() === provider.toLowerCase()
    );
    if (matches.length <= 1) return matches[0] || null;
    const sorted = [...matches].sort((a, b) => {
      const aConn = a?.status === 'connected' ? 1 : 0;
      const bConn = b?.status === 'connected' ? 1 : 0;
      if (aConn !== bConn) return bConn - aConn;
      const aTs = Date.parse(String(a?.lastSyncAt || a?.updatedAt || '')) || 0;
      const bTs = Date.parse(String(b?.lastSyncAt || b?.updatedAt || '')) || 0;
      if (aTs !== bTs) return bTs - aTs;
      return Number(a?.id || 0) - Number(b?.id || 0);
    });
    return sorted[0] || null;
  };

  const gbpInt = findIntegration('google_business');
  const gscInt = findIntegration('google_search_console');
  const fbInt = findIntegration('facebook');
  const igInt = findIntegration('instagram');
  const waInt = findIntegration('whatsapp');

  const gbpCred = src.gbpCred || null;
  const gbpSync = src.gbpSyncState || null;
  const metaCred = src.metaCred || null;
  const waCred = src.waCred || null;
  const restaurant = src.restaurantDoc || null;
  const cbMap = src.circuitBreakers || {};

  // --------------------------------------------------------------------------
  // 1. Google Business Profile
  // --------------------------------------------------------------------------
  const gbpHasVault = Boolean(
    gbpCred?.encryptedPayload ||
      gbpInt?.metadata?.hasVaultToken ||
      gbpInt?.metadata?.oauthConnected ||
      gbpCred?.accountName ||
      gbpCred?.locationName
  );
  const gbpExplicitDisconnected = gbpInt?.status === 'disconnected' && !gbpHasVault;
  const gbpTokenExpiresAt =
    (typeof gbpCred?.expiresAt === 'string' && gbpCred.expiresAt) ||
    (typeof gbpCred?.tokenExpiresAt === 'string' && gbpCred.tokenExpiresAt) ||
    (typeof gbpInt?.metadata?.tokenExpiresAt === 'string' && gbpInt.metadata.tokenExpiresAt) ||
    null;
  const gbpError = sanitizeConnectionError(
    gbpSync?.sync_status === 'failed'
      ? gbpSync?.last_error
      : gbpSync?.sync_status === 'rate_limited'
        ? gbpSync?.quota_notice || 'Google Business Profile API rate limit reached; automatic retry scheduled.'
        : gbpCred?.lastError || gbpInt?.metadata?.performanceApiError || null
  );
  const gbpVerified =
    gbpHasVault &&
    (gbpInt?.status === 'connected' ||
      gbpCred?.status === 'connected' ||
      gbpSync?.sync_status === 'synced' ||
      Boolean(gbpInt?.lastSyncAt) ||
      Boolean(gbpCred?.locationName));
  const gbpDerived = deriveCanonicalConnectionState({
    configured: gbpHasVault || gbpInt?.status === 'connected' || gbpInt?.status === 'expired',
    verifiedLive: gbpVerified,
    disconnectedExplicitly: gbpExplicitDisconnected,
    tokenExpiresAt: gbpTokenExpiresAt,
    tokenExpiredFlag: Boolean(gbpSync?.token_expired || gbpInt?.status === 'expired' || gbpCred?.status === 'expired'),
    syncing: gbpSync?.sync_status === 'syncing',
    errorMessage: gbpError,
    circuitOpen: cbMap.google_business_profile?.state === 'open',
  });
  const gbpLastSync =
    (typeof gbpSync?.last_successful_sync_at === 'string' && gbpSync.last_successful_sync_at) ||
    (typeof gbpInt?.lastSyncAt === 'string' && gbpInt.lastSyncAt) ||
    (typeof gbpCred?.lastSyncedAt === 'string' && gbpCred.lastSyncedAt) ||
    (typeof gbpCred?.updatedAt === 'string' && gbpCred.updatedAt) ||
    null;
  const gbpAccountName =
    String(
      gbpInt?.metadata?.locationTitle ||
        gbpInt?.accountIdentity ||
        gbpCred?.locationName ||
        gbpCred?.accountName ||
        ''
    ).trim() || null;
  const gbpAccountId =
    String(gbpInt?.metadata?.locationId || gbpInt?.metadata?.locationName || gbpCred?.locationId || '').trim() ||
    null;

  const gbpApiReachable =
    gbpDerived.canonicalState === 'CONNECTED_VERIFIED'
      ? true
      : gbpDerived.canonicalState === 'OFFLINE'
        ? false
        : null;
  const gbpStatusMeta = deriveDisplayStatusAndDimensions({
    canonicalState: gbpDerived.canonicalState,
    configured: gbpHasVault || gbpInt?.status === 'connected' || gbpInt?.status === 'expired',
    apiReachable: gbpApiReachable,
    lastSyncedAt: gbpLastSync,
    tokenExpiresAt: gbpTokenExpiresAt,
    hasToken: gbpHasVault,
    lastError: gbpError,
  });

  const gbpRecord: AuthoritativeServiceRecord = {
    provider: 'google_business_profile',
    providerGroup: 'google',
    label: 'Google Business Profile',
    tenantId: src.organisationId ?? null,
    restaurantId: src.restaurantId,
    configured: gbpHasVault || gbpInt?.status === 'connected' || gbpInt?.status === 'expired',
    canonicalState: gbpDerived.canonicalState,
    displayStatus: gbpStatusMeta.displayStatus,
    dimensions: gbpStatusMeta.dimensions,
    state: gbpDerived.legacyState,
    authStatus: gbpDerived.authStatus,
    operationalHealth: gbpDerived.operationalHealth,
    permissionStatus: gbpDerived.permissionStatus,
    apiReachable: gbpApiReachable,
    accountName: gbpAccountName,
    accountId: gbpAccountId,
    lastVerifiedAt: gbpLastSync,
    lastSyncedAt: gbpLastSync,
    tokenExpiresAt: gbpTokenExpiresAt,
    tokenExpiryHint: gbpTokenExpiresAt,
    webhookStatus: 'not_applicable',
    lastError: gbpError,
    healthMessage:
      gbpDerived.canonicalState === 'CONNECTED_VERIFIED'
        ? `Connected (${gbpAccountName || restaurant?.name || 'Verified GBP'}) · Hourly sync active.`
        : gbpError ||
          (gbpDerived.canonicalState === 'TOKEN_EXPIRED'
            ? 'Google Business Profile OAuth token expired. Re-authorize in Local Visibility → Google Business.'
            : gbpDerived.canonicalState === 'CONFIGURED_UNVERIFIED'
              ? 'Google Business Profile credentials stored, awaiting live API verification.'
              : 'Not connected. Authorize Google Business Profile in Local Visibility → Google Business.'),
    hideCredentialForm: gbpDerived.hideCredentialForm,
    canSyncNow: gbpDerived.canonicalState === 'CONNECTED_VERIFIED',
    canTestConnection: gbpHasVault || gbpInt?.status === 'connected',
    canDisconnect: gbpHasVault || Boolean(gbpInt && gbpInt.status !== 'disconnected'),
    serverConfigured: gbpHasVault,
    circuitBreaker: cbMap.google_business_profile,
    metadata: {
      syncStatus: gbpSync?.sync_status || null,
      accountEmail: gbpInt?.metadata?.accountEmail || null,
      locationsCount: Array.isArray(gbpInt?.metadata?.locations) ? gbpInt.metadata.locations.length : 0,
    },
  };

  // --------------------------------------------------------------------------
  // 2. Google Search Console
  // --------------------------------------------------------------------------
  const gbpScopesStr = String(gbpCred?.tokenScope || gbpInt?.metadata?.tokenScope || '').toLowerCase();
  const gscConfigured = Boolean(
    (gscInt && gscInt.status !== 'disconnected') ||
      gbpScopesStr.includes('webmasters') ||
      gbpScopesStr.includes('searchconsole')
  );
  const gscVerified = Boolean(gscInt?.status === 'connected' && (gscInt?.lastSyncAt || gscInt?.metadata?.siteUrl));
  const gscError = sanitizeConnectionError(gscInt?.metadata?.lastError || null);
  const gscDerived = deriveCanonicalConnectionState({
    configured: gscConfigured,
    verifiedLive: gscVerified,
    disconnectedExplicitly: gscInt?.status === 'disconnected',
    errorMessage: gscError,
    circuitOpen: cbMap.google_search_console?.state === 'open',
  });

  const gscLastSync = (typeof gscInt?.lastSyncAt === 'string' && gscInt.lastSyncAt) || null;
  const gscStatusMeta = deriveDisplayStatusAndDimensions({
    canonicalState: gscDerived.canonicalState,
    configured: gscConfigured,
    apiReachable: gscDerived.canonicalState === 'CONNECTED_VERIFIED' ? true : null,
    lastSyncedAt: gscLastSync,
    hasToken: gscConfigured,
    lastError: gscError,
  });

  const gscRecord: AuthoritativeServiceRecord = {
    provider: 'google_search_console',
    providerGroup: 'google',
    label: 'Google Search Console',
    tenantId: src.organisationId ?? null,
    restaurantId: src.restaurantId,
    configured: gscConfigured,
    canonicalState: gscDerived.canonicalState,
    displayStatus: gscStatusMeta.displayStatus,
    dimensions: gscStatusMeta.dimensions,
    state: gscDerived.legacyState,
    authStatus: gscDerived.authStatus,
    operationalHealth: gscDerived.operationalHealth,
    permissionStatus: gscDerived.permissionStatus,
    apiReachable: gscDerived.canonicalState === 'CONNECTED_VERIFIED' ? true : null,
    accountName: String(gscInt?.accountIdentity || gscInt?.metadata?.siteUrl || '').trim() || null,
    accountId: String(gscInt?.metadata?.siteUrl || '').trim() || null,
    lastVerifiedAt: gscLastSync,
    lastSyncedAt: gscLastSync,
    tokenExpiresAt: null,
    tokenExpiryHint: null,
    webhookStatus: 'not_applicable',
    lastError: gscError,
    healthMessage:
      gscDerived.canonicalState === 'CONNECTED_VERIFIED'
        ? `Connected to Search Console property (${gscInt?.metadata?.siteUrl || gscInt?.accountIdentity}).`
        : gscDerived.canonicalState === 'CONFIGURED_UNVERIFIED'
          ? 'Search Console scope detected; verify property ownership to import live search queries.'
          : 'Not configured. Connect Google Search Console property to import live search impressions and clicks.',
    hideCredentialForm: gscDerived.hideCredentialForm,
    canSyncNow: gscDerived.canonicalState === 'CONNECTED_VERIFIED',
    canTestConnection: gscConfigured,
    canDisconnect: Boolean(gscInt && gscInt.status !== 'disconnected'),
    serverConfigured: gscConfigured,
    circuitBreaker: cbMap.google_search_console,
  };

  // --------------------------------------------------------------------------
  // 3. Google Drive Encrypted Backups
  // --------------------------------------------------------------------------
  const driveConnected = Boolean(src.googleDriveConnected);
  const driveDerived = deriveCanonicalConnectionState({
    configured: driveConnected,
    verifiedLive: driveConnected,
    circuitOpen: cbMap.google_drive_backup?.state === 'open',
  });
  const driveStatusMeta = deriveDisplayStatusAndDimensions({
    canonicalState: driveDerived.canonicalState,
    configured: driveConnected,
    apiReachable: driveConnected ? true : null,
    lastSyncedAt: driveConnected ? nowIso : null,
    hasToken: driveConnected,
    lastError: null,
  });

  const driveRecord: AuthoritativeServiceRecord = {
    provider: 'google_drive_backup',
    providerGroup: 'google',
    label: 'Google Drive Backups',
    tenantId: src.organisationId ?? null,
    restaurantId: src.restaurantId,
    configured: driveConnected,
    canonicalState: driveDerived.canonicalState,
    displayStatus: driveStatusMeta.displayStatus,
    dimensions: driveStatusMeta.dimensions,
    state: driveDerived.legacyState,
    authStatus: driveDerived.authStatus,
    operationalHealth: driveDerived.operationalHealth,
    permissionStatus: driveConnected ? 'verified' : 'not_applicable',
    apiReachable: driveConnected ? true : null,
    accountName: src.googleDriveEmail || (driveConnected ? 'Connected Google Drive Session' : null),
    accountId: driveConnected ? 'Paanagam Intelligence Backups' : null,
    lastVerifiedAt: driveConnected ? nowIso : null,
    lastSyncedAt: driveConnected ? nowIso : null,
    tokenExpiresAt: null,
    tokenExpiryHint: driveConnected ? 'In-memory OAuth session token' : null,
    webhookStatus: 'not_applicable',
    lastError: null,
    healthMessage: driveConnected
      ? 'Google Drive backup session verified for folder "Paanagam Intelligence Backups" (AES-256-GCM).'
      : 'Session not authorized. Connect Google Drive for cloud backup uploads (local AES-256-GCM download remains active).',
    hideCredentialForm: driveDerived.hideCredentialForm,
    canSyncNow: driveConnected,
    canTestConnection: driveConnected,
    canDisconnect: driveConnected,
    serverConfigured: driveConnected,
    circuitBreaker: cbMap.google_drive_backup,
  };

  // --------------------------------------------------------------------------
  // 4 & 5. Meta Facebook Page & Instagram Business (with Phase 7 Distinct-ID Guard)
  // --------------------------------------------------------------------------
  const metaDec = src.metaCredDecrypted || {};
  const waDec = src.waCredDecrypted || {};

  const rawMetaAppId =
    String(
      fbInt?.metadata?.metaAppId ||
        fbInt?.metadata?.metaId ||
        igInt?.metadata?.metaAppId ||
        igInt?.metadata?.metaId ||
        metaCred?.metaAppId ||
        metaCred?.metaId ||
        metaDec?.metaId ||
        ''
    ).trim() || null;

  const rawFbPageId =
    String(
      fbInt?.metadata?.facebookPageId ||
        fbInt?.metadata?.pageId ||
        fbInt?.metadata?.selectedPageId ||
        metaCred?.pageId ||
        metaCred?.facebookPageId ||
        metaDec?.pageId ||
        metaDec?.facebookPageId ||
        ''
    ).trim() || null;
  const rawFbPageName =
    String(
      fbInt?.metadata?.facebookPageName ||
        fbInt?.metadata?.pageName ||
        fbInt?.accountIdentity ||
        metaCred?.pageName ||
        metaCred?.facebookPageName ||
        metaDec?.pageName ||
        metaDec?.facebookPageName ||
        ''
    ).trim() || null;
  const rawIgAccountId =
    String(
      igInt?.metadata?.instagramBusinessId ||
        igInt?.metadata?.instagramAccountId ||
        igInt?.metadata?.igBusinessId ||
        fbInt?.metadata?.instagramBusinessId ||
        fbInt?.metadata?.instagramAccountId ||
        metaCred?.instagramBusinessId ||
        metaCred?.instagramAccountId ||
        metaCred?.igBusinessId ||
        metaDec?.instagramBusinessId ||
        metaDec?.instagramAccountId ||
        ''
    ).trim() || null;
  const rawIgUsername =
    String(
      igInt?.metadata?.instagramHandle ||
        igInt?.metadata?.instagramUsername ||
        igInt?.accountIdentity ||
        fbInt?.metadata?.instagramHandle ||
        fbInt?.metadata?.instagramUsername ||
        metaCred?.instagramUsername ||
        metaCred?.instagramHandle ||
        metaCred?.igUsername ||
        metaDec?.instagramHandle ||
        metaDec?.instagramUsername ||
        ''
    ).trim() || null;
  const rawBusinessPortfolioId =
    String(
      fbInt?.metadata?.metaBusinessPortfolioId ||
        fbInt?.metadata?.metaBusinessId ||
        metaCred?.metaBusinessPortfolioId ||
        metaCred?.metaBusinessId ||
        metaCred?.businessPortfolioId ||
        metaDec?.metaBusinessId ||
        ''
    ).trim() || null;

  const metaIdentityCheck = validateDistinctMetaIdentities({
    metaAppId: rawMetaAppId,
    facebookPageId: rawFbPageId,
    facebookPageName: rawFbPageName,
    instagramBusinessId: rawIgAccountId,
    instagramUsername: rawIgUsername,
    metaBusinessPortfolioId: rawBusinessPortfolioId,
  });

  const fbPageId = metaIdentityCheck.sanitized.facebookPageId;
  const fbPageName = metaIdentityCheck.sanitized.facebookPageName;
  const igAccountId = metaIdentityCheck.sanitized.instagramBusinessId;
  const igUsername = metaIdentityCheck.sanitized.instagramUsername;

  const metaEnvToken = Boolean(src.metaEnvTokenPresent);
  const metaHasEncryptedToken = Boolean(
    metaCred?.encryptedPayload ||
      fbInt?.metadata?.hasVaultToken ||
      fbInt?.metadata?.storageMode === 'server_encrypted_aes256_gcm' ||
      igInt?.metadata?.storageMode === 'server_encrypted_aes256_gcm' ||
      metaEnvToken
  );
  const fbConfigured = Boolean(
    metaHasEncryptedToken || fbPageId || (fbInt && fbInt.status !== 'disconnected')
  );
  const fbTokenExpiresAt =
    (typeof metaCred?.expiresAt === 'string' && metaCred.expiresAt) ||
    (typeof metaCred?.tokenExpiresAt === 'string' && metaCred.tokenExpiresAt) ||
    (typeof fbInt?.tokenExpiresAt === 'string' && fbInt.tokenExpiresAt) ||
    (typeof fbInt?.metadata?.tokenExpiresAt === 'string' && fbInt.metadata.tokenExpiresAt) ||
    null;
  const fbIdIssue = metaIdentityCheck.issues.find((i) => i.toLowerCase().includes('facebook')) || null;
  const fbError = sanitizeConnectionError(
    fbIdIssue || fbInt?.metadata?.lastError || metaCred?.lastError || null
  );
  const fbVerified = Boolean(
    fbConfigured &&
      !fbIdIssue &&
      (fbInt?.status === 'connected' ||
        metaCred?.status === 'connected' ||
        (Boolean(metaCred?.encryptedPayload || metaEnvToken) &&
          Boolean(fbPageId) &&
          fbInt?.status !== 'disconnected')) &&
      (Boolean(fbPageId) || metaHasEncryptedToken)
  );
  const fbDerived = deriveCanonicalConnectionState({
    configured: fbConfigured,
    verifiedLive: fbVerified,
    disconnectedExplicitly: fbInt?.status === 'disconnected' && !metaHasEncryptedToken,
    tokenExpiresAt: fbTokenExpiresAt,
    tokenExpiredFlag: fbInt?.status === 'expired' || metaCred?.status === 'expired',
    errorMessage: fbError,
    circuitOpen: cbMap.meta_facebook?.state === 'open',
  });
  const fbLastSync =
    (typeof fbInt?.lastSyncAt === 'string' && fbInt.lastSyncAt) ||
    (typeof fbInt?.metadata?.lastVerifiedAt === 'string' && fbInt.metadata.lastVerifiedAt) ||
    (typeof metaCred?.lastSyncedAt === 'string' && metaCred.lastSyncedAt) ||
    (typeof metaCred?.updatedAt === 'string' && metaCred.updatedAt) ||
    null;
  const fbStatusMeta = deriveDisplayStatusAndDimensions({
    canonicalState: fbDerived.canonicalState,
    configured: fbConfigured,
    apiReachable: fbDerived.canonicalState === 'CONNECTED_VERIFIED' ? true : null,
    lastSyncedAt: fbLastSync,
    tokenExpiresAt: fbTokenExpiresAt,
    hasToken: metaHasEncryptedToken || fbVerified,
    lastError: fbError,
  });

  const fbRecord: AuthoritativeServiceRecord = {
    provider: 'meta_facebook',
    providerGroup: 'meta',
    label: 'Meta Facebook Page',
    tenantId: src.organisationId ?? null,
    restaurantId: src.restaurantId,
    configured: fbConfigured,
    canonicalState: fbDerived.canonicalState,
    displayStatus: fbStatusMeta.displayStatus,
    dimensions: fbStatusMeta.dimensions,
    state: fbDerived.legacyState,
    authStatus: fbDerived.authStatus,
    operationalHealth: fbDerived.operationalHealth,
    permissionStatus: fbDerived.permissionStatus,
    apiReachable: fbDerived.canonicalState === 'CONNECTED_VERIFIED' ? true : null,
    accountName: fbPageName,
    accountId: fbPageId,
    lastVerifiedAt: fbLastSync,
    lastSyncedAt: fbLastSync,
    tokenExpiresAt: fbTokenExpiresAt,
    tokenExpiryHint: fbTokenExpiresAt,
    webhookStatus: 'not_applicable',
    lastError: fbError,
    healthMessage:
      fbDerived.canonicalState === 'CONNECTED_VERIFIED'
        ? `Facebook Page "${fbPageName || fbPageId}" verified (Page ID ${fbPageId || 'linked'}).`
        : fbError ||
          (fbDerived.canonicalState === 'TOKEN_EXPIRED'
            ? 'Meta Facebook access token expired. Re-authorize in Marketing → Meta.'
            : fbDerived.canonicalState === 'CONFIGURED_UNVERIFIED'
              ? 'Meta credentials stored; verify Page ID and permissions via Meta OAuth.'
              : 'Not connected. Authorize your Facebook Page via Meta OAuth.'),
    hideCredentialForm: fbDerived.hideCredentialForm,
    canSyncNow: fbDerived.canonicalState === 'CONNECTED_VERIFIED',
    canTestConnection: fbConfigured,
    canDisconnect: fbConfigured,
    serverConfigured: fbConfigured,
    circuitBreaker: cbMap.meta_facebook,
    metadata: {
      metaAppId: metaIdentityCheck.sanitized.metaAppId,
      facebookPageId: fbPageId,
      pageId: fbPageId,
      pageName: fbPageName,
      metaBusinessPortfolioId: metaIdentityCheck.sanitized.metaBusinessPortfolioId,
      identityValidationIssues: metaIdentityCheck.issues,
    },
  };

  // --------------------------------------------------------------------------
  // 5. Meta Instagram Business
  // --------------------------------------------------------------------------
  const igConfigured = Boolean((igInt && igInt.status !== 'disconnected') || igAccountId);
  const igIdIssue =
    metaIdentityCheck.issues.find((i) => i.toLowerCase().includes('instagram')) || null;
  const igError = sanitizeConnectionError(igIdIssue || igInt?.metadata?.lastError || null);
  const igVerified = Boolean(
    igConfigured &&
      !igIdIssue &&
      Boolean(igAccountId) &&
      (igInt?.status === 'connected' || fbVerified)
  );
  const igDerived = deriveCanonicalConnectionState({
    configured: igConfigured,
    verifiedLive: igVerified,
    disconnectedExplicitly: igInt?.status === 'disconnected' && !igAccountId,
    tokenExpiresAt: fbTokenExpiresAt,
    tokenExpiredFlag: igInt?.status === 'expired' || metaCred?.status === 'expired',
    errorMessage: igError,
    circuitOpen: cbMap.meta_instagram?.state === 'open',
  });
  const igLastSync =
    (typeof igInt?.lastSyncAt === 'string' && igInt.lastSyncAt) || fbLastSync;
  const igStatusMeta = deriveDisplayStatusAndDimensions({
    canonicalState: igDerived.canonicalState,
    configured: igConfigured,
    apiReachable: igDerived.canonicalState === 'CONNECTED_VERIFIED' ? true : null,
    lastSyncedAt: igLastSync,
    tokenExpiresAt: fbTokenExpiresAt,
    hasToken: metaHasEncryptedToken || igVerified,
    lastError: igError,
  });

  const igRecord: AuthoritativeServiceRecord = {
    provider: 'meta_instagram',
    providerGroup: 'meta',
    label: 'Meta Instagram Business',
    tenantId: src.organisationId ?? null,
    restaurantId: src.restaurantId,
    configured: igConfigured,
    canonicalState: igDerived.canonicalState,
    displayStatus: igStatusMeta.displayStatus,
    dimensions: igStatusMeta.dimensions,
    state: igDerived.legacyState,
    authStatus: igDerived.authStatus,
    operationalHealth: igDerived.operationalHealth,
    permissionStatus: igDerived.permissionStatus,
    apiReachable: igDerived.canonicalState === 'CONNECTED_VERIFIED' ? true : null,
    accountName: igUsername,
    accountId: igAccountId,
    lastVerifiedAt: igLastSync,
    lastSyncedAt: igLastSync,
    tokenExpiresAt: fbTokenExpiresAt,
    tokenExpiryHint: fbTokenExpiresAt,
    webhookStatus: 'not_applicable',
    lastError: igError,
    healthMessage:
      igDerived.canonicalState === 'CONNECTED_VERIFIED'
        ? `Instagram Business "${igUsername || igAccountId}" verified (IG Business ID ${igAccountId}).`
        : igError ||
          (igDerived.canonicalState === 'TOKEN_EXPIRED'
            ? 'Instagram access token expired. Re-authorize via Meta OAuth.'
            : 'Not connected. Link an Instagram Business Account to your Facebook Page via Meta OAuth.'),
    hideCredentialForm: igDerived.hideCredentialForm,
    canSyncNow: igDerived.canonicalState === 'CONNECTED_VERIFIED',
    canTestConnection: igConfigured,
    canDisconnect: igConfigured,
    serverConfigured: igConfigured,
    circuitBreaker: cbMap.meta_instagram,
    metadata: {
      metaAppId: metaIdentityCheck.sanitized.metaAppId,
      instagramBusinessId: igAccountId,
      instagramAccountId: igAccountId,
      instagramUsername: igUsername,
      metaBusinessPortfolioId: metaIdentityCheck.sanitized.metaBusinessPortfolioId,
      identityValidationIssues: metaIdentityCheck.issues,
    },
  };

  // --------------------------------------------------------------------------
  // 6. WhatsApp Cloud API
  // --------------------------------------------------------------------------
  const waEnvToken = Boolean(src.whatsappEnvTokenPresent ?? process.env.WHATSAPP_ACCESS_TOKEN);
  const waHasVault = Boolean(
    waCred?.encryptedPayload ||
      waInt?.metadata?.hasVaultToken ||
      waInt?.metadata?.storageMode === 'server_encrypted_aes256_gcm' ||
      waEnvToken
  );
  const waPhoneNumberId =
    String(
      waInt?.metadata?.phoneNumberId ||
        waCred?.phoneNumberId ||
        waDec?.phoneNumberId ||
        (waEnvToken ? process.env.WHATSAPP_PHONE_NUMBER_ID || '' : '')
    ).trim() || null;
  const waWabaId =
    String(
      waInt?.metadata?.wabaId ||
        waCred?.wabaId ||
        waDec?.wabaId ||
        (waEnvToken ? process.env.WHATSAPP_WABA_ID || process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || '' : '')
    ).trim() || null;
  const waDisplayPhone =
    String(
      waInt?.metadata?.displayPhoneNumber ||
        waInt?.accountIdentity ||
        waCred?.displayPhoneNumber ||
        (waEnvToken ? process.env.WHATSAPP_DISPLAY_NUMBER || '' : '')
    ).trim() || null;
  const waConfigured = Boolean(
    waHasVault || waPhoneNumberId || waWabaId || (waInt && waInt.status !== 'disconnected')
  );
  const waError = sanitizeConnectionError(waInt?.metadata?.lastError || waCred?.lastError || null);
  const waTokenExpiresAt =
    (typeof waCred?.expiresAt === 'string' && waCred.expiresAt) ||
    (typeof waInt?.metadata?.tokenExpiresAt === 'string' && waInt.metadata.tokenExpiresAt) ||
    null;
  const waVerified = Boolean(
    waHasVault &&
      Boolean(waPhoneNumberId) &&
      (waInt?.status === 'connected' || waCred?.status === 'connected')
  );
  const waDerived = deriveCanonicalConnectionState({
    configured: waConfigured,
    verifiedLive: waVerified,
    disconnectedExplicitly: waInt?.status === 'disconnected' && !waHasVault,
    tokenExpiresAt: waTokenExpiresAt,
    tokenExpiredFlag: waInt?.status === 'expired' || waCred?.status === 'expired',
    errorMessage: waError,
    circuitOpen: cbMap.whatsapp_cloud_api?.state === 'open',
  });
  const waLastSync =
    (typeof waInt?.metadata?.lastVerifiedAt === 'string' && waInt.metadata.lastVerifiedAt) ||
    (typeof waInt?.lastSyncAt === 'string' && waInt.lastSyncAt) ||
    (typeof waCred?.lastSyncedAt === 'string' && waCred.lastSyncedAt) ||
    (typeof waCred?.updatedAt === 'string' && waCred.updatedAt) ||
    null;
  const waVerifyTokenConfigured = Boolean(waInt?.metadata?.webhookVerifyToken || process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN);
  const waWebhookStatus: WebhookStatusKind = !waConfigured
    ? 'unconfigured'
    : waInt?.metadata?.webhookVerifiedAt
      ? 'verified'
      : waVerifyTokenConfigured
        ? 'configured'
        : 'unconfigured';

  const waStatusMeta = deriveDisplayStatusAndDimensions({
    canonicalState: waDerived.canonicalState,
    configured: waConfigured,
    apiReachable: waDerived.canonicalState === 'CONNECTED_VERIFIED' ? true : null,
    lastSyncedAt: waLastSync,
    tokenExpiresAt: waTokenExpiresAt,
    hasToken: waHasVault,
    lastError: waError,
  });

  const waRecord: AuthoritativeServiceRecord = {
    provider: 'whatsapp_cloud_api',
    providerGroup: 'whatsapp',
    label: 'WhatsApp Cloud API',
    tenantId: src.organisationId ?? null,
    restaurantId: src.restaurantId,
    configured: waConfigured,
    canonicalState: waDerived.canonicalState,
    displayStatus: waStatusMeta.displayStatus,
    dimensions: waStatusMeta.dimensions,
    state: waDerived.legacyState,
    authStatus: waDerived.authStatus,
    operationalHealth: waDerived.operationalHealth,
    permissionStatus: waDerived.permissionStatus,
    apiReachable: waDerived.canonicalState === 'CONNECTED_VERIFIED' ? true : null,
    accountName: waDisplayPhone,
    accountId: waPhoneNumberId,
    lastVerifiedAt: waLastSync,
    lastSyncedAt: waLastSync,
    tokenExpiresAt: waTokenExpiresAt,
    tokenExpiryHint: waTokenExpiresAt,
    webhookStatus: waWebhookStatus,
    lastError: waError,
    healthMessage:
      waDerived.canonicalState === 'CONNECTED_VERIFIED'
        ? `WhatsApp Cloud API verified (${waDisplayPhone || waPhoneNumberId}).`
        : waError ||
          (waDerived.canonicalState === 'CONFIGURED_UNVERIFIED'
            ? waHasVault
              ? 'WhatsApp Cloud API configured; run live verification in Communication → WhatsApp.'
              : 'WhatsApp IDs saved without a Cloud API access token. Save token in Communication → WhatsApp.'
            : waDerived.canonicalState === 'TOKEN_EXPIRED'
              ? 'WhatsApp Cloud API access token expired. Save a fresh System User token in Communication → WhatsApp.'
              : 'Not configured. Configure WABA, Phone Number ID, and Cloud API token in Communication → WhatsApp.'),
    hideCredentialForm: waDerived.hideCredentialForm,
    canSyncNow: waDerived.canonicalState === 'CONNECTED_VERIFIED',
    canTestConnection: waConfigured,
    canDisconnect: Boolean(waCred || (waInt && waInt.status !== 'disconnected')),
    serverConfigured: waHasVault,
    circuitBreaker: cbMap.whatsapp_cloud_api,
    metadata: {
      wabaId: waWabaId,
      phoneNumberId: waPhoneNumberId,
      displayPhoneNumber: waDisplayPhone,
      hasVaultToken: waHasVault,
      webhookVerifyTokenConfigured: waVerifyTokenConfigured,
    },
  };

  // --------------------------------------------------------------------------
  // 7. Built-in Gemini AI Engine (Truthful quota & failure inspection)
  // --------------------------------------------------------------------------
  const geminiConfigured = Boolean(
    src.geminiApiKeyPresent ?? (process.env.GEMINI_API_KEY || process.env.API_KEY)
  );
  const aiRuns = Array.isArray(src.aiRuns) ? src.aiRuns : [];
  // Legacy AI runs without a provider remain supported; explicitly non-Gemini runs cannot verify Gemini.
  const geminiRuns = aiRuns.filter((run) => !run.provider || String(run.provider).toLowerCase().includes('gemini'));
  const sortedRuns = [...geminiRuns].sort((a, b) => {
    const ta = Date.parse(String(a?.createdAt || a?.timestamp || '')) || 0;
    const tb = Date.parse(String(b?.createdAt || b?.timestamp || '')) || 0;
    return tb - ta;
  });
  const latestRun = sortedRuns[0] || null;
  const lastSuccessRun =
    sortedRuns.find((r) => {
      const st = String(r?.status || '').toLowerCase();
      return st === 'success' || st === 'completed' || st === 'ok';
    }) || null;
  const recentWindowRuns = sortedRuns.slice(0, 5);
  const recentFailures = recentWindowRuns.filter((r) => {
    const st = String(r?.status || '').toLowerCase();
    return st === 'error' || st === 'failed' || st === 'quota_exceeded' || st === 'rate_limited';
  });

  const latestFailed =
    latestRun &&
    ['error', 'failed', 'quota_exceeded', 'rate_limited'].includes(String(latestRun.status || '').toLowerCase());
  const latestAiErrorText = latestFailed
    ? sanitizeConnectionError(latestRun?.error || latestRun?.outputSummary || latestRun?.errorMessage || 'Recent Gemini request failed.')
    : null;
  const cbGemini = cbMap.gemini_ai;
  const quotaExhausted =
    Boolean(latestAiErrorText && /429|quota|resource_exhausted|rate limit/i.test(latestAiErrorText)) ||
    Boolean(cbGemini?.lastError && /429|quota|resource_exhausted|rate limit/i.test(cbGemini.lastError));

  const geminiError =
    latestAiErrorText ||
    (cbGemini && cbGemini.state === 'open' ? sanitizeConnectionError(cbGemini.lastError) : null);

  const geminiDerived = deriveCanonicalConnectionState({
    configured: geminiConfigured,
    verifiedLive: geminiConfigured && Boolean(lastSuccessRun) && !latestFailed && !(cbGemini?.state === 'open'),
    errorMessage: geminiError,
    circuitOpen: cbGemini?.state === 'open',
  });
  const activeTextModel = (process.env.GEMINI_MODEL || 'gemini-4-hydrogen').trim() || 'gemini-4-hydrogen';
  const activeImageModel =
    (process.env.GEMINI_IMAGE_MODEL || 'gemini-3.1-flash-lite-image').trim() || 'gemini-3.1-flash-lite-image';
  const lastAiSuccessAt =
    (lastSuccessRun && String(lastSuccessRun.createdAt || lastSuccessRun.timestamp || '')) || null;
  const geminiApiReachable = !geminiConfigured
    ? false
    : geminiDerived.canonicalState === 'CONNECTED_VERIFIED'
      ? true
      : geminiDerived.canonicalState === 'DEGRADED' || geminiDerived.canonicalState === 'PERMISSION_REQUIRED'
        ? false
        : null;
  const geminiStatusMeta = deriveDisplayStatusAndDimensions({
    canonicalState: geminiDerived.canonicalState,
    configured: geminiConfigured,
    apiReachable: geminiApiReachable,
    lastSyncedAt: lastAiSuccessAt,
    tokenRequired: false,
    hasToken: geminiConfigured,
    lastError: geminiError,
  });

  const geminiRecord: AuthoritativeServiceRecord = {
    provider: 'gemini_ai',
    providerGroup: 'ai',
    label: 'Built-in Gemini AI Engine',
    tenantId: src.organisationId ?? null,
    restaurantId: src.restaurantId,
    configured: geminiConfigured,
    canonicalState: geminiDerived.canonicalState,
    displayStatus: geminiStatusMeta.displayStatus,
    dimensions: geminiStatusMeta.dimensions,
    state: geminiDerived.legacyState,
    authStatus: geminiDerived.authStatus,
    operationalHealth: geminiDerived.operationalHealth,
    permissionStatus: geminiDerived.permissionStatus,
    apiReachable: geminiApiReachable,
    accountName: `${activeTextModel} · ${activeImageModel}`,
    accountId: 'server-side-gemini',
    lastVerifiedAt: lastAiSuccessAt,
    lastSyncedAt: lastAiSuccessAt,
    tokenExpiresAt: null,
    tokenExpiryHint: 'Managed server-side secret',
    webhookStatus: 'not_applicable',
    lastError: geminiError,
    healthMessage: !geminiConfigured
      ? 'GEMINI_API_KEY is not configured on the server.'
      : quotaExhausted
        ? 'Gemini quota limit reached (HTTP 429). Cached data remains available; AI generation will resume automatically when quota resets.'
        : geminiError
          ? `Gemini AI degraded: ${geminiError}`
          : geminiDerived.canonicalState === 'CONNECTED_VERIFIED'
            ? `Built-in server-side Gemini active (${activeTextModel}).`
            : 'Gemini configured; successful runtime verification pending.',
    hideCredentialForm: true,
    canSyncNow: false,
    canTestConnection: geminiConfigured,
    canDisconnect: false,
    serverConfigured: geminiConfigured,
    circuitBreaker: cbGemini,
    metadata: {
      textModel: activeTextModel,
      imageModel: activeImageModel,
      quotaExhausted,
      recentFailureCount: recentFailures.length,
      lastSuccessfulAiRequestAt: lastAiSuccessAt,
      totalRunsSampled: sortedRuns.length,
    },
  };

  // Presence of a server key is configuration evidence, never authentication or live API evidence.
  const airouterConfigured = src.airouterApiKeyPresent ?? Boolean(String(process.env.AIROUTER_API_KEY || '').trim());
  const airouterState = deriveCanonicalConnectionState({ configured: airouterConfigured, verifiedLive: false });
  const airouterDimensions = deriveDisplayStatusAndDimensions({
    canonicalState: airouterState.canonicalState, configured: airouterConfigured,
    apiReachable: null, lastSyncedAt: null, tokenRequired: false, hasToken: airouterConfigured, lastError: null,
  });
  const airouterRecord: AuthoritativeServiceRecord = {
    provider: 'airouter', providerGroup: 'ai', label: 'AIRouter', tenantId: src.organisationId ?? null,
    restaurantId: src.restaurantId, configured: airouterConfigured,
    canonicalState: airouterState.canonicalState, displayStatus: airouterDimensions.displayStatus,
    dimensions: airouterDimensions.dimensions, state: airouterState.legacyState,
    authStatus: airouterState.authStatus, operationalHealth: airouterState.operationalHealth,
    permissionStatus: airouterState.permissionStatus, apiReachable: null, accountName: null, accountId: null,
    lastVerifiedAt: null, lastSyncedAt: null, tokenExpiresAt: null, tokenExpiryHint: 'Managed server-side secret',
    webhookStatus: 'not_applicable', lastError: null,
    healthMessage: airouterConfigured ? 'AIRouter configured; verify using AI preferences.' : 'AIRouter server configuration is missing.',
    hideCredentialForm: true, canSyncNow: false, canTestConnection: false, canDisconnect: false,
    serverConfigured: airouterConfigured,
  };
  return [gbpRecord, gscRecord, driveRecord, fbRecord, igRecord, waRecord, geminiRecord, airouterRecord];
}

/**
 * Fetches all real Firestore documents for a restaurant and produces the single
 * authoritative connection registry used by Overview, Connectivity, Marketing, and Diagnostics.
 */
export async function getAuthoritativeConnectionRegistry(params: {
  restaurantId: number;
  organisationId?: number | null;
  idToken: string;
  googleDriveConnected?: boolean;
  googleDriveEmail?: string | null;
  circuitBreakers?: Record<string, CircuitBreakerStatus>;
}): Promise<AuthoritativeServiceRecord[]> {
  const base = `restaurants/${params.restaurantId}`;
  const [
    restaurantDoc,
    integrations,
    gbpCredPrimary,
    gbpCredLegacy,
    gbpSyncState,
    metaCredPrimary,
    metaCredLegacy,
    waCredPrimary,
    waCredLegacy,
    aiRuns,
  ] = await Promise.all([
    getDoc<Record<string, any>>(base, params.idToken).catch(() => null),
    queryCollection<Record<string, any>>(base, 'integrations', [], params.idToken).catch(() => []),
    getDoc<Record<string, any>>(`${base}/credentials/google_business`, params.idToken).catch(() => null),
    getDoc<Record<string, any>>(`${base}/credentials/google_business_profile`, params.idToken).catch(() => null),
    getDoc<Record<string, any>>(`${base}/gbpSyncState/current`, params.idToken).catch(() => null),
    getDoc<Record<string, any>>(`${base}/credentials/meta`, params.idToken).catch(() => null),
    getDoc<Record<string, any>>(`${base}/credentials/meta_graph`, params.idToken).catch(() => null),
    getDoc<Record<string, any>>(`${base}/credentials/whatsapp`, params.idToken).catch(() => null),
    getDoc<Record<string, any>>(`${base}/credentials/whatsapp_cloud_api`, params.idToken).catch(() => null),
    queryCollection<Record<string, any>>(base, 'aiRuns', [], params.idToken).catch(() => []),
  ]);

  const metaCred = metaCredPrimary || metaCredLegacy;
  const waCred = waCredPrimary || waCredLegacy;

  let metaCredDecrypted: Record<string, any> | null = null;
  if (metaCred?.encryptedPayload && metaCred?.iv && metaCred?.authTag) {
    try {
      const dec = decryptCredential<Record<string, any>>(
        metaCred.encryptedPayload,
        metaCred.iv,
        metaCred.authTag
      );
      metaCredDecrypted = {
        metaId: dec.metaId ?? null,
        metaBusinessId: dec.metaBusinessId ?? null,
        pageId: dec.pageId ?? null,
        facebookPageId: dec.facebookPageId ?? null,
        pageName: dec.pageName ?? dec.facebookPageName ?? null,
        instagramBusinessId: dec.instagramBusinessId ?? null,
        instagramHandle: dec.instagramHandle ?? null,
      };
    } catch {
      metaCredDecrypted = null;
    }
  }

  let waCredDecrypted: Record<string, any> | null = null;
  if (waCred?.encryptedPayload && waCred?.iv && waCred?.authTag) {
    try {
      const dec = decryptCredential<Record<string, any>>(
        waCred.encryptedPayload,
        waCred.iv,
        waCred.authTag
      );
      waCredDecrypted = {
        phoneNumberId: dec.phoneNumberId ?? null,
        wabaId: dec.wabaId ?? null,
        whatsappMetaAppId: dec.whatsappMetaAppId ?? null,
      };
    } catch {
      waCredDecrypted = null;
    }
  }

  return evaluateAuthoritativeConnectionRegistry({
    restaurantId: params.restaurantId,
    organisationId: params.organisationId ?? null,
    restaurantDoc,
    integrations,
    gbpCred: gbpCredPrimary || gbpCredLegacy,
    gbpSyncState,
    metaCred,
    metaCredDecrypted,
    waCred,
    waCredDecrypted,
    aiRuns,
    googleDriveConnected: params.googleDriveConnected,
    googleDriveEmail: params.googleDriveEmail,
    metaEnvTokenPresent: Boolean((process.env.META_ACCESS_TOKEN || '').trim()),
    whatsappEnvTokenPresent: Boolean((process.env.WHATSAPP_ACCESS_TOKEN || '').trim()),
    circuitBreakers: params.circuitBreakers,
  });
}
