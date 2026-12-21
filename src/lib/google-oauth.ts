import crypto from 'node:crypto';

export const GOOGLE_BUSINESS_SCOPES = [
  'https://www.googleapis.com/auth/business.manage',
  'openid',
  'email',
  'profile',
] as const;

export const GOOGLE_OAUTH_CALLBACK_PATH = '/api/auth/google/callback';

export const VERIFIED_DEV_ORIGIN =
  'https://ais-dev-gcrimvoqaxc2hy6q52kzfw-628429809448.asia-east1.run.app';
export const VERIFIED_SHARED_ORIGIN =
  'https://ais-pre-gcrimvoqaxc2hy6q52kzfw-628429809448.asia-east1.run.app';
export const FIREBASE_APPLET_OAUTH_CLIENT_ID =
  '135557955895-u5ppgaia4hlm2oq42ucn5i2ustuhbmlr.apps.googleusercontent.com';

export type GoogleOAuthClientOverride = {
  clientId?: string | null;
  clientSecret?: string | null;
};

export interface GoogleOAuthBackendConfig {
  clientId: string;
  clientSecret: string;
  activeOrigin: string;
  redirectUri: string;
  authorizedJavaScriptOrigins: string[];
  authorizedRedirectUris: string[];
  hasClientId: boolean;
  hasClientSecret: boolean;
  configured: boolean;
  source: 'workspace_vault' | 'environment' | 'mixed' | 'none';
}

export interface PublicGoogleOAuthConfigStatus {
  configured: boolean;
  hasClientId: boolean;
  hasClientSecret: boolean;
  clientId: string | null;
  clientIdMasked: string | null;
  frontendUrl: string;
  backendApiUrl: string;
  oauthCallbackPath: string;
  redirectUri: string;
  isProductionStableOrigin: boolean;
  stableProductionRedirectUri: string | null;
  authorizedJavaScriptOrigins: string[];
  authorizedRedirectUris: string[];
  scopes: string[];
}

export interface PendingGoogleOAuthState {
  state: string;
  restaurantId: number;
  ownerUid: string;
  organisationId: number;
  idToken: string;
  locationIndex: number;
  loginHint: string | null;
  origin: string;
  redirectUri: string;
  createdAt: number;
  expiresAt: number;
}

export interface GoogleOAuthTokenResponse {
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number;
  scope: string;
  tokenType: string;
  idToken: string | null;
}

export type GmbConnectionState =
  | 'CONNECTED'
  | 'NOT_CONNECTED'
  | 'TOKEN_EXPIRED'
  | 'API_ERROR'
  | 'DISCONNECTED';

export interface GmbConnectionChecks {
  oauthConfigured: boolean;
  oauthValid: boolean;
  accessTokenValid: boolean;
  refreshTokenAvailable: boolean;
  tokenRefreshAttempted: boolean;
  tokenRefreshSucceeded: boolean;
  apiAccessible: boolean;
  accountLocationVerified: boolean;
}

export interface GmbStoredSessionInput {
  accessToken: string;
  refreshToken?: string | null;
  email?: string | null;
  scope?: string | null;
  oauthClientId?: string | null;
  expiresAt?: string | null;
}

export interface GmbConnectionEvaluationResult {
  state: GmbConnectionState;
  connected: boolean;
  message: string;
  error: string | null;
  canRetry: boolean;
  autoRefreshed: boolean;
  accountName: string | null;
  locationName: string | null;
  locationTitle: string | null;
  accountEmail: string | null;
  checkedAt: string;
  checks: GmbConnectionChecks;
}

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const pendingStates = new Map<string, PendingGoogleOAuthState>();

export function sanitizeEnvCredential(raw: string | undefined | null): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  // Reject unreplaced template placeholders
  if (/^\[ENTER_NEW_GOOGLE_CLIENT_(ID|SECRET)\]$/i.test(val)) return '';
  if (/^your[_-]?google[_-]?client/i.test(val)) return '';
  return val;
}

/**
 * Strictly parses an origin string into protocol + hostname[:port].
 * Rejects wildcard domains, embedded callback paths, and unverified localhost origins.
 */
export function normalizeStrictOrigin(raw: string | undefined | null): string | null {
  const val = String(raw || '').trim();
  if (!val || val.includes('*')) return null;
  try {
    const parsed = new URL(val);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function isRevisionSpecificCloudRunHost(hostname: string): boolean {
  const host = String(hostname || '').trim().toLowerCase();
  return host.endsWith('.run.app') && host.includes('---');
}

export function isDevOrPreviewOrigin(origin: string | null | undefined): boolean {
  const normalized = normalizeStrictOrigin(origin);
  if (!normalized) return false;
  try {
    const { hostname } = new URL(normalized);
    const lower = hostname.toLowerCase();
    return lower.startsWith('ais-dev-') || lower.startsWith('ais-pre-');
  } catch {
    return false;
  }
}

export function isProductionStableOrigin(origin: string | null | undefined): boolean {
  const normalized = normalizeStrictOrigin(origin);
  if (!normalized) return false;
  try {
    const { hostname } = new URL(normalized);
    if (isRevisionSpecificCloudRunHost(hostname)) return false;
    if (isDevOrPreviewOrigin(normalized)) return false;
    return true;
  } catch {
    return false;
  }
}

export function resolveStableProductionOrigin(): string | null {
  const candidates = [
    normalizeStrictOrigin(process.env.PRODUCTION_APP_URL),
    normalizeStrictOrigin(process.env.CUSTOM_DOMAIN_URL),
    normalizeStrictOrigin(process.env.APP_URL),
  ];
  for (const candidate of candidates) {
    if (candidate && isProductionStableOrigin(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function isTrustedHostedOrigin(origin: string | null | undefined): boolean {
  const normalized = normalizeStrictOrigin(origin);
  if (!normalized) return false;
  try {
    const { hostname } = new URL(normalized);
    if (isRevisionSpecificCloudRunHost(hostname)) {
      return false;
    }
    return (
      hostname.endsWith('.run.app') ||
      hostname.endsWith('.web.app') ||
      hostname.endsWith('.firebaseapp.com')
    );
  } catch {
    return false;
  }
}

export function getConfiguredGoogleOAuthOrigins(requestOriginCandidate?: string | null): string[] {
  const normalizedRequestOrigin = normalizeStrictOrigin(requestOriginCandidate);
  const candidates: Array<string | null> = [
    normalizedRequestOrigin && isTrustedHostedOrigin(normalizedRequestOrigin)
      ? normalizedRequestOrigin
      : null,
    normalizeStrictOrigin(process.env.PRODUCTION_APP_URL),
    normalizeStrictOrigin(process.env.CUSTOM_DOMAIN_URL),
    ...(process.env.ALLOWED_OAUTH_ORIGINS || '')
      .split(',')
      .map((item) => normalizeStrictOrigin(item)),
    VERIFIED_SHARED_ORIGIN,
    normalizeStrictOrigin(process.env.APP_URL),
    VERIFIED_DEV_ORIGIN,
  ];

  const seen = new Set<string>();
  const origins: string[] = [];
  for (const origin of candidates) {
    if (origin && !seen.has(origin)) {
      seen.add(origin);
      origins.push(origin);
    }
  }
  return origins;
}

export function resolveActiveOAuthOrigin(requestOriginCandidate?: string | null): string {
  const allowedOrigins = getConfiguredGoogleOAuthOrigins(requestOriginCandidate);
  const normalizedCandidate = normalizeStrictOrigin(requestOriginCandidate);
  const stableProdOrigin = resolveStableProductionOrigin();

  if (
    process.env.NODE_ENV === 'production' &&
    stableProdOrigin &&
    (!normalizedCandidate ||
      !isProductionStableOrigin(normalizedCandidate) ||
      isDevOrPreviewOrigin(normalizedCandidate))
  ) {
    return stableProdOrigin;
  }

  if (
    normalizedCandidate &&
    (allowedOrigins.includes(normalizedCandidate) || isTrustedHostedOrigin(normalizedCandidate))
  ) {
    return normalizedCandidate;
  }
  if (process.env.NODE_ENV === 'production' && stableProdOrigin) {
    return stableProdOrigin;
  }
  const envAppOrigin = normalizeStrictOrigin(process.env.APP_URL);
  if (envAppOrigin) {
    return envAppOrigin;
  }
  if (stableProdOrigin) {
    return stableProdOrigin;
  }
  return VERIFIED_DEV_ORIGIN;
}

export function maskGoogleClientId(clientId: string): string | null {
  const trimmed = clientId.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 16) {
    return `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`;
  }
  return `${trimmed.slice(0, 12)}…${trimmed.slice(-26)}`;
}

export function getGoogleOAuthRedirectUri(
  originOrAppUrlOverride?: string | null
): string {
  const resolvedOrigin = resolveActiveOAuthOrigin(originOrAppUrlOverride);
  return `${resolvedOrigin}${GOOGLE_OAUTH_CALLBACK_PATH}`;
}

export function getGoogleOAuthBackendConfig(
  originOrAppUrlOverride?: string | null,
  clientOverride?: GoogleOAuthClientOverride | null
): GoogleOAuthBackendConfig {
  // Prefer workspace-saved encrypted backend credentials when present, falling back to backend env vars.
  // Never fall back to hardcoded IDs or VITE_* vars.
  const vaultClientId = sanitizeEnvCredential(clientOverride?.clientId);
  const vaultClientSecret = sanitizeEnvCredential(clientOverride?.clientSecret);
  const envClientId = sanitizeEnvCredential(process.env.GOOGLE_CLIENT_ID);
  const envClientSecret = sanitizeEnvCredential(process.env.GOOGLE_CLIENT_SECRET);

  const clientId = vaultClientId || envClientId;
  const clientSecret = vaultClientSecret || envClientSecret;

  let source: GoogleOAuthBackendConfig['source'] = 'none';
  if (vaultClientId && vaultClientSecret) {
    source = 'workspace_vault';
  } else if (envClientId && envClientSecret && !vaultClientId && !vaultClientSecret) {
    source = 'environment';
  } else if (clientId || clientSecret) {
    source = 'mixed';
  }

  const authorizedJavaScriptOrigins = getConfiguredGoogleOAuthOrigins(originOrAppUrlOverride);
  const authorizedRedirectUris = authorizedJavaScriptOrigins.map(
    (origin) => `${origin}${GOOGLE_OAUTH_CALLBACK_PATH}`
  );
  const activeOrigin = resolveActiveOAuthOrigin(originOrAppUrlOverride);
  const redirectUri = `${activeOrigin}${GOOGLE_OAUTH_CALLBACK_PATH}`;

  return {
    clientId,
    clientSecret,
    activeOrigin,
    redirectUri,
    authorizedJavaScriptOrigins,
    authorizedRedirectUris,
    hasClientId: Boolean(clientId),
    hasClientSecret: Boolean(clientSecret),
    configured: Boolean(clientId && clientSecret),
    source,
  };
}

export function getPublicGoogleOAuthConfigStatus(
  originOrAppUrlOverride?: string | null,
  clientOverride?: GoogleOAuthClientOverride | null
): PublicGoogleOAuthConfigStatus {
  const cfg = getGoogleOAuthBackendConfig(originOrAppUrlOverride, clientOverride);
  const stableOrigin =
    resolveStableProductionOrigin() ||
    (isProductionStableOrigin(cfg.activeOrigin) ? cfg.activeOrigin : null);
  return {
    configured: cfg.configured,
    hasClientId: cfg.hasClientId,
    hasClientSecret: cfg.hasClientSecret,
    // Client ID is a public OAuth identifier (Client Secret is NEVER returned)
    clientId: cfg.clientId || null,
    clientIdMasked: maskGoogleClientId(cfg.clientId),
    frontendUrl: cfg.activeOrigin,
    backendApiUrl: cfg.activeOrigin,
    oauthCallbackPath: GOOGLE_OAUTH_CALLBACK_PATH,
    redirectUri: cfg.redirectUri,
    isProductionStableOrigin: isProductionStableOrigin(cfg.activeOrigin),
    stableProductionRedirectUri: stableOrigin ? `${stableOrigin}${GOOGLE_OAUTH_CALLBACK_PATH}` : null,
    authorizedJavaScriptOrigins: cfg.authorizedJavaScriptOrigins,
    authorizedRedirectUris: cfg.authorizedRedirectUris,
    scopes: [...GOOGLE_BUSINESS_SCOPES],
  };
}

export function isCredentialMismatchedWithActiveClient(
  storedOAuthClientId: string | null | undefined,
  clientOverride?: GoogleOAuthClientOverride | null
): boolean {
  const active = getGoogleOAuthBackendConfig(null, clientOverride).clientId;
  const stored = String(storedOAuthClientId || '').trim();
  // Always permit tokens minted via the applet's provisioned Firebase Google Auth OAuth client
  if (stored && stored === FIREBASE_APPLET_OAUTH_CLIENT_ID) {
    return false;
  }
  // If no active backend client ID is configured yet, any other stored legacy credential cannot be reused.
  if (!active) return Boolean(stored);
  // If a credential has no recorded client ID or a different client ID, treat as stale and require re-auth.
  if (!stored) return true;
  return stored !== active;
}

export function pruneExpiredOAuthStates(nowMs: number = Date.now()): void {
  for (const [key, value] of pendingStates.entries()) {
    if (value.expiresAt <= nowMs) {
      pendingStates.delete(key);
    }
  }
}

export function createGoogleOAuthState(params: {
  restaurantId: number;
  ownerUid: string;
  organisationId: number;
  idToken: string;
  locationIndex: number;
  loginHint?: string | null;
  originCandidate?: string | null;
}): PendingGoogleOAuthState {
  pruneExpiredOAuthStates();
  const state = crypto.randomBytes(32).toString('hex');
  const origin = resolveActiveOAuthOrigin(params.originCandidate);
  const redirectUri = `${origin}${GOOGLE_OAUTH_CALLBACK_PATH}`;
  const nowMs = Date.now();
  const record: PendingGoogleOAuthState = {
    state,
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    organisationId: params.organisationId,
    idToken: params.idToken,
    locationIndex: params.locationIndex,
    loginHint: params.loginHint?.trim() || null,
    origin,
    redirectUri,
    createdAt: nowMs,
    expiresAt: nowMs + STATE_TTL_MS,
  };
  pendingStates.set(state, record);
  return record;
}

export function consumeGoogleOAuthState(
  state: string,
  nowMs: number = Date.now()
): PendingGoogleOAuthState | null {
  pruneExpiredOAuthStates(nowMs);
  const trimmed = String(state || '').trim();
  if (!trimmed) return null;
  const record = pendingStates.get(trimmed);
  if (!record) return null;
  pendingStates.delete(trimmed);
  if (record.expiresAt <= nowMs) return null;
  return record;
}

export function buildGoogleAuthorizationUrl(params: {
  state: string;
  includeVisibilityReadScopes?: boolean;
  loginHint?: string | null;
  redirectUriOverride?: string;
  appUrlOverride?: string;
  clientOverride?: GoogleOAuthClientOverride | null;
}): { url: string; redirectUri: string; scopes: string[] } {
  const cfg = getGoogleOAuthBackendConfig(params.appUrlOverride, params.clientOverride);
  if (!cfg.configured) {
    throw new Error(
      'Google OAuth credentials are not configured on the backend. Save Client ID and Client Secret or set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in server environment variables.'
    );
  }

  const redirectUri = params.redirectUriOverride || cfg.redirectUri;
  const scopes: string[] = [...GOOGLE_BUSINESS_SCOPES];
  if (params.includeVisibilityReadScopes === true) scopes.push('https://www.googleapis.com/auth/webmasters.readonly', 'https://www.googleapis.com/auth/analytics.readonly');
  const query = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: scopes.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state: params.state,
  });

  if (params.loginHint?.trim()) {
    query.set('login_hint', params.loginHint.trim());
  }

  return {
    url: `https://accounts.google.com/o/oauth2/v2/auth?${query.toString()}`,
    redirectUri,
    scopes,
  };
}

export async function exchangeGoogleAuthorizationCode(
  code: string,
  options?: {
    fetchImpl?: typeof fetch;
    redirectUriOverride?: string;
    appUrlOverride?: string;
    clientOverride?: GoogleOAuthClientOverride | null;
  }
): Promise<GoogleOAuthTokenResponse> {
  const cfg = getGoogleOAuthBackendConfig(options?.appUrlOverride, options?.clientOverride);
  if (!cfg.configured) {
    throw new Error(
      'Google OAuth credentials (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET) are not configured on the server.'
    );
  }

  const trimmedCode = String(code || '').trim();
  if (!trimmedCode) {
    throw new Error('Authorization code is missing.');
  }

  const redirectUri = options?.redirectUriOverride || cfg.redirectUri;
  const fetchImpl = options?.fetchImpl || fetch;
  const body = new URLSearchParams({
    code: trimmedCode,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });

  const resp = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const json: any = await resp.json().catch(() => ({}));
  if (!resp.ok || !json?.access_token) {
    const errCode = String(json?.error || `HTTP_${resp.status}`);
    const errDesc = String(json?.error_description || 'Google OAuth2 authorization code exchange failed.');
    throw new Error(`${errCode}: ${errDesc}`);
  }

  return {
    accessToken: String(json.access_token),
    refreshToken:
      typeof json.refresh_token === 'string' && json.refresh_token.trim()
        ? json.refresh_token.trim()
        : null,
    expiresIn: Math.max(60, Number(json.expires_in) || 3500),
    scope: String(json.scope || ''),
    tokenType: String(json.token_type || 'Bearer'),
    idToken: typeof json.id_token === 'string' ? json.id_token : null,
  };
}

const googleRefreshes = new WeakMap<typeof fetch, Map<string, Promise<GoogleOAuthTokenResponse>>>();

export async function refreshGoogleAccessToken(
  refreshToken: string,
  options?: {
    fetchImpl?: typeof fetch;
    clientOverride?: GoogleOAuthClientOverride | null;
  }
): Promise<GoogleOAuthTokenResponse> {
  const cfg = getGoogleOAuthBackendConfig(null, options?.clientOverride);
  if (!cfg.configured) {
    throw new Error(
      'Google OAuth credentials (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET) are not configured on the server.'
    );
  }

  const trimmedRefresh = String(refreshToken || '').trim();
  if (!trimmedRefresh) {
    throw new Error(
      'Refresh token is missing. Re-authorize Google Business Profile to obtain an offline refresh token.'
    );
  }

  const fetchImpl = options?.fetchImpl || fetch;
  const grantKey = crypto.createHash('sha256')
    .update(JSON.stringify([cfg.clientId, cfg.clientSecret, trimmedRefresh]))
    .digest('hex');
  let active = googleRefreshes.get(fetchImpl);
  if (!active) {
    active = new Map();
    googleRefreshes.set(fetchImpl, active);
  }
  const pending = active.get(grantKey);
  if (pending) return pending;

  const request = requestGoogleTokenRefresh(fetchImpl, cfg, trimmedRefresh);
  active.set(grantKey, request);
  try {
    return await request;
  } finally {
    active.delete(grantKey);
  }
}

async function requestGoogleTokenRefresh(
  fetchImpl: typeof fetch,
  cfg: { clientId: string; clientSecret: string },
  trimmedRefresh: string,
): Promise<GoogleOAuthTokenResponse> {
  const body = new URLSearchParams({
    refresh_token: trimmedRefresh,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    grant_type: 'refresh_token',
  });

  const resp = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => { throw new Error('Google OAuth token refresh service is unavailable.'); });

  const json: any = await resp.json().catch(() => ({}));
  if (!resp.ok || !json?.access_token) {
    const classifications = ['invalid_grant', 'invalid_client', 'unauthorized_client', 'deleted_client'];
    const errCode = classifications.includes(json?.error) ? json.error : `HTTP_${resp.status}`;
    throw new Error(`${errCode}: Google OAuth token refresh failed.`);
  }

  return {
    accessToken: String(json.access_token),
    refreshToken:
      typeof json.refresh_token === 'string' && json.refresh_token.trim()
        ? json.refresh_token.trim()
        : trimmedRefresh,
    expiresIn: Math.max(60, Number(json.expires_in) || 3500),
    scope: String(json.scope || ''),
    tokenType: String(json.token_type || 'Bearer'),
    idToken: typeof json.id_token === 'string' ? json.id_token : null,
  };
}

export function isPermanentAuthRevocationError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('invalid_grant') ||
    lower.includes('invalid_client') ||
    lower.includes('unauthorized_client') ||
    lower.includes('deleted_client') ||
    lower.includes('token has been expired or revoked') ||
    lower.includes('revoked')
  );
}

/**
 * Evaluates actual Google Business Profile connection status by performing real backend verification:
 * 1. OAuth app configuration & credential client match
 * 2. Access token validity (expiry + live oauth2.googleapis.com/tokeninfo + business.manage scope)
 * 3. Refresh token availability & automatic secure refresh on TOKEN_EXPIRED
 * 4. Live Google Business Profile API accessibility (mybusinessaccountmanagement v1/accounts)
 * 5. Connected Google Business Profile account & location verification
 *
 * NEVER returns CONNECTED merely because Client ID/Secret exist or a database flag says "connected".
 */
export async function evaluateGmbConnectionStatus(params: {
  clientOverride?: GoogleOAuthClientOverride | null;
  storedSession: GmbStoredSessionInput | null;
  integrationStatus?: string | null;
  existingAccountName?: string | null;
  existingLocationName?: string | null;
  existingLocationTitle?: string | null;
  existingEmail?: string | null;
  nowMs?: number;
  fetchImpl?: typeof fetch;
  onTokenRefreshed?: (refreshed: {
    accessToken: string;
    refreshToken: string | null;
    expiresAt: Date;
    scope: string;
    oauthClientId: string;
    email: string | null;
  }) => Promise<void>;
}): Promise<GmbConnectionEvaluationResult> {
  const nowMs = params.nowMs ?? Date.now();
  const checkedAt = new Date(nowMs).toISOString();
  const fetchImpl = params.fetchImpl || fetch;
  const cfg = getGoogleOAuthBackendConfig(null, params.clientOverride);

  const checks: GmbConnectionChecks = {
    oauthConfigured: cfg.configured,
    oauthValid: false,
    accessTokenValid: false,
    refreshTokenAvailable: Boolean(params.storedSession?.refreshToken),
    tokenRefreshAttempted: false,
    tokenRefreshSucceeded: false,
    apiAccessible: false,
    accountLocationVerified: false,
  };

  const baseEmail = params.storedSession?.email || params.existingEmail || null;
  const baseAccount = params.existingAccountName || null;
  const baseLocName = params.existingLocationName || null;
  const baseLocTitle = params.existingLocationTitle || null;

  const isExplicitlyDisconnected = params.integrationStatus === 'disconnected';
  const hasStoredAccessToken = Boolean(params.storedSession?.accessToken?.trim());
  const hasStoredRefreshToken = Boolean(params.storedSession?.refreshToken?.trim());
  const hasStoredSession = hasStoredAccessToken || hasStoredRefreshToken;

  // 1. Missing backend OAuth app credentials
  if (!cfg.configured) {
    return {
      state: isExplicitlyDisconnected ? 'DISCONNECTED' : 'NOT_CONNECTED',
      connected: false,
      message: 'Google OAuth Client ID and Client Secret are not configured.',
      error: 'Configure Google OAuth Client ID and Client Secret below to connect Google Business Profile.',
      canRetry: false,
      autoRefreshed: false,
      accountName: baseAccount,
      locationName: baseLocName,
      locationTitle: baseLocTitle,
      accountEmail: baseEmail,
      checkedAt,
      checks,
    };
  }

  // 2. Explicitly disconnected (with no active stored tokens) or missing stored OAuth tokens
  if (!hasStoredSession) {
    return {
      state: isExplicitlyDisconnected ? 'DISCONNECTED' : 'NOT_CONNECTED',
      connected: false,
      message: isExplicitlyDisconnected
        ? 'Google Business Profile is disconnected.'
        : 'Google Business Profile is not connected yet.',
      error: null,
      canRetry: false,
      autoRefreshed: false,
      accountName: baseAccount,
      locationName: baseLocName,
      locationTitle: baseLocTitle,
      accountEmail: baseEmail,
      checkedAt,
      checks,
    };
  }

  // 3. Stored token created by an older/different OAuth Client ID
  if (isCredentialMismatchedWithActiveClient(params.storedSession?.oauthClientId, params.clientOverride)) {
    return {
      state: 'NOT_CONNECTED',
      connected: false,
      message: 'Stored Google OAuth session does not match the active Client ID.',
      error:
        'Your stored Google authorization was issued by a previous OAuth Client ID. Click Connect Google Business Profile to authorize with the active credentials.',
      canRetry: false,
      autoRefreshed: false,
      accountName: baseAccount,
      locationName: baseLocName,
      locationTitle: baseLocTitle,
      accountEmail: baseEmail,
      checkedAt,
      checks,
    };
  }

  let activeAccessToken = String(params.storedSession?.accessToken || '').trim();
  let activeRefreshToken = params.storedSession?.refreshToken?.trim() || null;
  let activeScope = String(params.storedSession?.scope || '');
  let activeEmail = baseEmail;
  let autoRefreshed = false;

  const expiresAtMs = params.storedSession?.expiresAt
    ? new Date(params.storedSession.expiresAt).getTime()
    : NaN;
  // Proactively refresh 10 minutes before expiry so the connection stays permanently alive without interruption
  const PROACTIVE_REFRESH_BUFFER_MS = 10 * 60_000;
  const isLocallyExpired =
    !activeAccessToken ||
    (Number.isFinite(expiresAtMs) && expiresAtMs <= nowMs + PROACTIVE_REFRESH_BUFFER_MS);

  const attemptAutoRefresh = async (reason: string): Promise<GmbConnectionEvaluationResult | null> => {
    if (!activeRefreshToken) {
      return {
        state: 'TOKEN_EXPIRED',
        connected: false,
        message: 'Google OAuth access token expired and no refresh token is available.',
        error: `${reason} Reconnect Google Business Profile to obtain a fresh offline refresh token.`,
        canRetry: false,
        autoRefreshed: false,
        accountName: baseAccount,
        locationName: baseLocName,
        locationTitle: baseLocTitle,
        accountEmail: activeEmail,
        checkedAt,
        checks,
      };
    }

    checks.tokenRefreshAttempted = true;
    try {
      const refreshed = await refreshGoogleAccessToken(activeRefreshToken, {
        fetchImpl,
        clientOverride: params.clientOverride,
      });
      activeAccessToken = refreshed.accessToken;
      activeRefreshToken = refreshed.refreshToken || activeRefreshToken;
      activeScope = refreshed.scope || activeScope || 'https://www.googleapis.com/auth/business.manage';
      checks.tokenRefreshSucceeded = true;
      checks.accessTokenValid = true;
      autoRefreshed = true;

      if (params.onTokenRefreshed) {
        await params.onTokenRefreshed({
          accessToken: activeAccessToken,
          refreshToken: activeRefreshToken,
          expiresAt: new Date(nowMs + refreshed.expiresIn * 1000),
          scope: activeScope,
          oauthClientId: cfg.clientId,
          email: activeEmail,
        });
      }
      return null;
    } catch (refreshErr: any) {
      const errMsg = String(refreshErr?.message || 'Automatic Google token refresh failed.');
      if (isPermanentAuthRevocationError(errMsg)) {
        return {
          state: 'NOT_CONNECTED',
          connected: false,
          message: 'Google OAuth credentials were revoked or rejected.',
          error: `Automatic token refresh failed (${errMsg}). Reconnect Google Business Profile below.`,
          canRetry: false,
          autoRefreshed: false,
          accountName: baseAccount,
          locationName: baseLocName,
          locationTitle: baseLocTitle,
          accountEmail: activeEmail,
          checkedAt,
          checks,
        };
      }
      return {
        state: 'API_ERROR',
        connected: false,
        message: 'Unable to reach Google OAuth token refresh service.',
        error: errMsg,
        canRetry: true,
        autoRefreshed: false,
        accountName: baseAccount,
        locationName: baseLocName,
        locationTitle: baseLocTitle,
        accountEmail: activeEmail,
        checkedAt,
        checks,
      };
    }
  };

  // 4. Verify access token validity (auto-refresh if expired or rejected by tokeninfo)
  if (isLocallyExpired) {
    const refreshFailure = await attemptAutoRefresh('Google access token has expired.');
    if (refreshFailure) return refreshFailure;
  } else {
    try {
      const tokenInfoRes = await fetchImpl(
        `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(activeAccessToken)}`
      );
      const tokenInfoJson: any = await tokenInfoRes.json().catch(() => ({}));

      if (tokenInfoRes.ok && !tokenInfoJson?.error) {
        checks.accessTokenValid = true;
        if (typeof tokenInfoJson.scope === 'string' && tokenInfoJson.scope.trim()) {
          activeScope = tokenInfoJson.scope.trim();
        }
        if (typeof tokenInfoJson.email === 'string' && tokenInfoJson.email.trim()) {
          activeEmail = tokenInfoJson.email.trim();
        }
      } else if (tokenInfoRes.status === 400 || tokenInfoRes.status === 401) {
        const refreshFailure = await attemptAutoRefresh(
          tokenInfoJson?.error_description || 'Google rejected the stored access token.'
        );
        if (refreshFailure) return refreshFailure;
      } else {
        return {
          state: 'API_ERROR',
          connected: false,
          message: 'Google OAuth token verification service returned an error.',
          error:
            tokenInfoJson?.error_description ||
            `Google tokeninfo probe returned HTTP ${tokenInfoRes.status}.`,
          canRetry: true,
          autoRefreshed,
          accountName: baseAccount,
          locationName: baseLocName,
          locationTitle: baseLocTitle,
          accountEmail: activeEmail,
          checkedAt,
          checks,
        };
      }
    } catch (netErr: any) {
      return {
        state: 'API_ERROR',
        connected: false,
        message: 'Network error while validating Google OAuth token.',
        error: netErr?.message || 'Failed to contact oauth2.googleapis.com/tokeninfo.',
        canRetry: true,
        autoRefreshed,
        accountName: baseAccount,
        locationName: baseLocName,
        locationTitle: baseLocTitle,
        accountEmail: activeEmail,
        checkedAt,
        checks,
      };
    }
  }

  // Verify business.manage scope
  if (activeScope && !activeScope.includes('business.manage')) {
    return {
      state: 'NOT_CONNECTED',
      connected: false,
      message: 'Missing required Google Business Profile permission (business.manage).',
      error:
        'The authorized Google token does not grant https://www.googleapis.com/auth/business.manage. Reconnect and approve Google Business Profile access.',
      canRetry: false,
      autoRefreshed,
      accountName: baseAccount,
      locationName: baseLocName,
      locationTitle: baseLocTitle,
      accountEmail: activeEmail,
      checkedAt,
      checks,
    };
  }

  checks.oauthValid = true;

  // 5. Verify live Google Business Profile API accessibility & connected account/location
  const probeAccountsApi = async (bearerToken: string) => {
    const resp = await fetchImpl('https://mybusinessaccountmanagement.googleapis.com/v1/accounts', {
      headers: { Authorization: `Bearer ${bearerToken}` },
    });
    const json: any = await resp.json().catch(() => ({}));
    return { resp, json };
  };

  try {
    let { resp: acctResp, json: acctJson } = await probeAccountsApi(activeAccessToken);

    // If GBP API returns 401 and we haven't refreshed yet, attempt one secure auto-refresh
    if (acctResp.status === 401 && !checks.tokenRefreshAttempted) {
      const refreshFailure = await attemptAutoRefresh(
        acctJson?.error?.message || 'Google Business Profile API rejected the access token.'
      );
      if (refreshFailure) return refreshFailure;
      const retried = await probeAccountsApi(activeAccessToken);
      acctResp = retried.resp;
      acctJson = retried.json;
    }

    if (acctResp.status === 401) {
      return {
        state: 'NOT_CONNECTED',
        connected: false,
        message: 'Google Business Profile authorization is no longer valid.',
        error:
          acctJson?.error?.message ||
          'Google Business Profile API returned 401 Unauthorized. Reconnect your Google account.',
        canRetry: false,
        autoRefreshed,
        accountName: baseAccount,
        locationName: baseLocName,
        locationTitle: baseLocTitle,
        accountEmail: activeEmail,
        checkedAt,
        checks,
      };
    }

    if (!acctResp.ok) {
      return {
        state: 'API_ERROR',
        connected: false,
        message: 'Google Business Profile API check failed.',
        error:
          acctJson?.error?.message ||
          `Google Business Profile Account Management API returned HTTP ${acctResp.status}.`,
        canRetry: true,
        autoRefreshed,
        accountName: baseAccount,
        locationName: baseLocName,
        locationTitle: baseLocTitle,
        accountEmail: activeEmail,
        checkedAt,
        checks,
      };
    }

    checks.apiAccessible = true;
    const accounts: Array<{ name?: string; accountName?: string }> = Array.isArray(acctJson?.accounts)
      ? acctJson.accounts
      : [];

    if (accounts.length === 0) {
      return {
        state: 'API_ERROR',
        connected: false,
        message: 'No Google Business Profile account found for the authorized Google user.',
        error:
          'Google OAuth succeeded, but no Google Business Profile accounts were returned for this Google login. Verify business ownership in Google Business Profile.',
        canRetry: true,
        autoRefreshed,
        accountName: baseAccount,
        locationName: baseLocName,
        locationTitle: baseLocTitle,
        accountEmail: activeEmail,
        checkedAt,
        checks,
      };
    }

    const matchedAccount =
      (baseAccount && accounts.find((a) => a.name === baseAccount)) || accounts[0];
    const verifiedAccountName = matchedAccount?.name || baseAccount;

    // Preserve existing verified location selection, or probe locations once if none saved yet
    let verifiedLocationName = baseLocName;
    let verifiedLocationTitle = baseLocTitle;

    if (!verifiedLocationName && !verifiedLocationTitle && verifiedAccountName) {
      try {
        const locResp = await fetchImpl(
          `https://mybusinessbusinessinformation.googleapis.com/v1/${verifiedAccountName}/locations?readMask=name,title`,
          { headers: { Authorization: `Bearer ${activeAccessToken}` } }
        );
        if (locResp.ok) {
          const locJson: any = await locResp.json().catch(() => ({}));
          const firstLoc = Array.isArray(locJson?.locations) ? locJson.locations[0] : null;
          if (firstLoc) {
            verifiedLocationName = firstLoc.name || null;
            verifiedLocationTitle = firstLoc.title || null;
          }
        }
      } catch {
        // Non-fatal: account is verified and location may be pending Google verification
      }
    }

    checks.accountLocationVerified = Boolean(verifiedAccountName);

    return {
      state: 'CONNECTED',
      connected: true,
      message: 'Google Business Profile connected successfully.',
      error: null,
      canRetry: false,
      autoRefreshed,
      accountName: verifiedAccountName,
      locationName: verifiedLocationName,
      locationTitle: verifiedLocationTitle,
      accountEmail: activeEmail,
      checkedAt,
      checks,
    };
  } catch (apiErr: any) {
    return {
      state: 'API_ERROR',
      connected: false,
      message: 'Failed to reach Google Business Profile API.',
      error: apiErr?.message || 'Network failure contacting Google Business Profile API.',
      canRetry: true,
      autoRefreshed,
      accountName: baseAccount,
      locationName: baseLocName,
      locationTitle: baseLocTitle,
      accountEmail: activeEmail,
      checkedAt,
      checks,
    };
  }
}
