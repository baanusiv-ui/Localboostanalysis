import crypto from 'node:crypto';

/**
 * Central Dual-App Configuration & Isolation Contract for Localboostanalysis (Paanagam)
 *
 * App 1 — Namakkal Market (Facebook + Instagram + Ads + Analytics)
 * App 2 — Paanagam Messaging (WhatsApp Business Cloud API)
 *
 * Security invariant: Secrets and App IDs for the two Meta applications MUST remain
 * strictly separated. Never use META_APP_SECRET for WhatsApp webhook verification.
 */

export const NAMAKKAL_MARKET_META_CONFIG = {
  appName: 'Namakkal Market — Meta',
  appId: '29188659877407279',
  configId: '1445505124333564',
  businessId: '5650861795028175',
  facebookPageId: '1317192611485832',
  facebookPageName: 'நாமக்கல் உழவர் சந்தை',
  instagramBusinessAccountId: '17841407419997469',
  instagramUsername: '@namakkal_ulavar_santhai',
  systemUserId: '61596452710184',
  graphApiVersion: 'v21.0',
  scopes: [
    'pages_show_list',
    'pages_read_engagement',
    'pages_manage_posts',
    'read_insights',
    'instagram_basic',
    'instagram_content_publish',
    'instagram_manage_insights',
    'ads_read',
    'business_management',
  ] as readonly string[],
} as const;

export const PAANAGAM_WHATSAPP_CONFIG = {
  appName: 'Paanagam Messaging — WhatsApp',
  metaAppId: '2778182889262054',
  businessPortfolioId: '1220162205109484',
  wabaId: '1153607770460877',
  phoneNumberId: '1538899789298059',
  displayNumber: '+91 94887 13616',
  displayDigits: '919488713616',
  systemUserId: '61597050691112',
  defaultGraphApiVersion: 'v27.0',
  scopes: ['whatsapp_business_messaging', 'whatsapp_business_management'] as readonly string[],
  preservedWebsiteWebhookUrl: 'https://96degree.co.in/api/webhooks/whatsapp',
  posWebhookUrl: 'https://paanagampos-1000670241728.asia-southeast1.run.app/api/webhooks/whatsapp',
  subscribedFields: [
    'messages',
    'message_template_status_update',
    'message_template_quality_update',
  ] as readonly string[],
} as const;

/** Shared identity is opt-in. Do not allow a competing legacy automatic-reply
 * path when POS and PBOS use the same registered sender. The worker only
 * projects durable inbox events and produces approval-only drafts. */
export function isPbosSharedWhatsappSenderReady(
  env: Record<string, string | undefined> = process.env
): boolean {
  if (env.PBOS_WHATSAPP_SHARED_SENDER_ENABLED !== '1') return true;
  const id = String(env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const waba = String(env.WHATSAPP_WABA_ID || env.WHATSAPP_BUSINESS_ACCOUNT_ID || '').trim();
  const appId = String(env.WHATSAPP_META_APP_ID || '').trim();
  return id === PAANAGAM_WHATSAPP_CONFIG.phoneNumberId &&
    waba === PAANAGAM_WHATSAPP_CONFIG.wabaId &&
    appId === PAANAGAM_WHATSAPP_CONFIG.metaAppId &&
    env.PBOS_WHATSAPP_INBOX_WORKER_ENABLED === '1' &&
    Boolean(String(env.WHATSAPP_META_APP_SECRET || '').trim()) &&
    !isCrossAppSecretReuse(env);
}

export const PERMANENT_META_LEGAL_URLS = {
  privacyPolicy: 'https://96degree.co.in/privacy-policy.html',
  dataDeletionInstructions: 'https://96degree.co.in/data-deletion.html',
  dataDeletionCallback: 'https://96degree.co.in/api/meta/data-deletion',
} as const;

/**
 * Obsolete / misassigned Meta & WhatsApp asset IDs explicitly forbidden for Paanagam WhatsApp:
 * - 1141437475556104 (Paanagama — not WhatsApp-enabled)
 * - 1712639070205380 (Namakkal Market Make WABA)
 * - 102421852745880 (unrelated phone ID)
 * - 2120765425218505 (unrelated or unidentified asset)
 * - 659350459843324 / 779454168588200 / 1353107624562971 (superseded sandbox/legacy IDs)
 */
export const OBSOLETE_WHATSAPP_ASSET_IDS = new Set<string>([
  '1141437475556104',
  '1712639070205380',
  '102421852745880',
  '2120765425218505',
  '659350459843324',
  '779454168588200',
  '1353107624562971',
]);

const GRAPH_VERSION_RE = /^v\d+\.\d+$/;
const NUMERIC_META_ID_RE = /^[0-9]{5,40}$/;

export function isObsoleteWhatsappAssetId(rawId: unknown): boolean {
  const id = String(rawId ?? '').trim();
  return id.length > 0 && OBSOLETE_WHATSAPP_ASSET_IDS.has(id);
}

export function assertNotObsoleteWhatsappAsset(
  rawId: unknown,
  fieldLabel = 'WhatsApp Asset ID'
): string {
  const id = String(rawId ?? '').trim();
  if (id && OBSOLETE_WHATSAPP_ASSET_IDS.has(id)) {
    throw new Error(
      `${fieldLabel} "${id}" is an obsolete/unapproved asset ID and is blocked. Use Phone Number ID ${PAANAGAM_WHATSAPP_CONFIG.phoneNumberId} and WABA ID ${PAANAGAM_WHATSAPP_CONFIG.wabaId} for Paanagam Messaging (${PAANAGAM_WHATSAPP_CONFIG.metaAppId}).`
    );
  }
  return id;
}

export function resolveNamakkalMetaAppId(env: Record<string, string | undefined> = process.env): string {
  const candidate = String(env.META_APP_ID || env.VITE_META_APP_ID || '').trim();
  return NUMERIC_META_ID_RE.test(candidate) ? candidate : NAMAKKAL_MARKET_META_CONFIG.appId;
}

export function resolveNamakkalMetaConfigId(env: Record<string, string | undefined> = process.env): string {
  const candidate = String(env.META_CONFIG_ID || '').trim();
  return NUMERIC_META_ID_RE.test(candidate) ? candidate : NAMAKKAL_MARKET_META_CONFIG.configId;
}

export function resolveNamakkalMetaBusinessId(env: Record<string, string | undefined> = process.env): string {
  const candidate = String(env.META_BUSINESS_ID || '').trim();
  return NUMERIC_META_ID_RE.test(candidate) ? candidate : NAMAKKAL_MARKET_META_CONFIG.businessId;
}

export function resolveWhatsappMetaAppId(env: Record<string, string | undefined> = process.env): string {
  const candidate = String(env.WHATSAPP_META_APP_ID || '').trim();
  if (candidate && !isObsoleteWhatsappAssetId(candidate) && NUMERIC_META_ID_RE.test(candidate)) {
    return candidate;
  }
  return PAANAGAM_WHATSAPP_CONFIG.metaAppId;
}

export function resolveWhatsappBusinessPortfolioId(
  env: Record<string, string | undefined> = process.env
): string {
  const candidate = String(env.WHATSAPP_BUSINESS_PORTFOLIO_ID || '').trim();
  if (candidate && !isObsoleteWhatsappAssetId(candidate) && NUMERIC_META_ID_RE.test(candidate)) {
    return candidate;
  }
  return PAANAGAM_WHATSAPP_CONFIG.businessPortfolioId;
}

export function resolveWhatsappWabaId(
  storedWabaId?: unknown,
  env: Record<string, string | undefined> = process.env
): string {
  const stored = String(storedWabaId ?? '').trim();
  if (stored && !isObsoleteWhatsappAssetId(stored) && NUMERIC_META_ID_RE.test(stored)) {
    return stored;
  }
  const envVal = String(env.WHATSAPP_WABA_ID || env.WHATSAPP_BUSINESS_ACCOUNT_ID || '').trim();
  if (envVal && !isObsoleteWhatsappAssetId(envVal) && NUMERIC_META_ID_RE.test(envVal)) {
    return envVal;
  }
  return PAANAGAM_WHATSAPP_CONFIG.wabaId;
}

export function resolveWhatsappPhoneId(
  storedPhoneNumberId?: unknown,
  env: Record<string, string | undefined> = process.env
): string {
  const stored = String(storedPhoneNumberId ?? '').trim();
  if (stored && !isObsoleteWhatsappAssetId(stored) && NUMERIC_META_ID_RE.test(stored)) {
    return stored;
  }
  const envVal = String(env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  if (envVal && !isObsoleteWhatsappAssetId(envVal) && NUMERIC_META_ID_RE.test(envVal)) {
    return envVal;
  }
  return PAANAGAM_WHATSAPP_CONFIG.phoneNumberId;
}

export function resolveWhatsappGraphApiVersion(
  env: Record<string, string | undefined> = process.env
): string {
  const raw = String(
    env.WHATSAPP_GRAPH_API_VERSION ||
      env.WHATSAPP_API_VERSION ||
      PAANAGAM_WHATSAPP_CONFIG.defaultGraphApiVersion
  ).trim();
  return GRAPH_VERSION_RE.test(raw) ? raw : PAANAGAM_WHATSAPP_CONFIG.defaultGraphApiVersion;
}

export function isWhatsappMockModeEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  const raw = String(env.WHATSAPP_MOCK_MODE || 'false').trim().toLowerCase();
  return raw === 'true' || raw === '1';
}

export function isWhatsappIntegrationEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  const raw = String(env.WHATSAPP_INTEGRATION_ENABLED || 'true').trim().toLowerCase();
  return raw !== 'false' && raw !== '0';
}

export function isCrossAppSecretReuse(
  env: Record<string, string | undefined> = process.env
): boolean {
  const metaSecret = String(env.META_APP_SECRET || '').trim();
  const waSecret = String(env.WHATSAPP_META_APP_SECRET || '').trim();
  return Boolean(metaSecret && waSecret && metaSecret === waSecret);
}

export function resolveWhatsappAppSecret(
  env: Record<string, string | undefined> = process.env
): string {
  // STRICT ISOLATION: never fall back to Namakkal Market META_APP_SECRET
  return String(env.WHATSAPP_META_APP_SECRET || '').trim();
}

export function resolveProductionAppUrl(
  env: Record<string, string | undefined> = process.env,
  fallbackUrl = ''
): string {
  const candidate = String(
    env.PRODUCTION_APP_URL || env.APP_URL || env.PAANAGAM_INTELLIGENCE_URL || fallbackUrl
  )
    .trim()
    .replace(/\/+$/, '');
  return candidate;
}

export function resolveProductionUrls(
  env: Record<string, string | undefined> = process.env,
  fallbackUrl = ''
): {
  appUrl: string;
  metaRedirectUri: string;
  whatsappWebhookUrl: string;
  isStableProductionUrl: boolean;
} {
  const appUrl = resolveProductionAppUrl(env, fallbackUrl);
  const explicitRedirect = String(env.META_REDIRECT_URI || '').trim();
  const explicitWaWebhook = String(env.WHATSAPP_WEBHOOK_URL || '').trim();
  const isStableProductionUrl = Boolean(
    appUrl &&
      /^https:\/\//i.test(appUrl) &&
      !/ais-dev-|ais-pre-|localhost|127\.0\.0\.1/i.test(appUrl)
  );
  return {
    appUrl,
    metaRedirectUri: explicitRedirect || (appUrl ? `${appUrl}/auth/meta/callback` : '/auth/meta/callback'),
    whatsappWebhookUrl:
      explicitWaWebhook || (appUrl ? `${appUrl}/api/webhooks/whatsapp` : '/api/webhooks/whatsapp'),
    isStableProductionUrl,
  };
}

export interface WhatsappGraphCompatibilityResult {
  version: string;
  compatible: boolean;
  httpStatus: number | null;
  detail: string;
  checkedAt: string;
}

/**
 * Verifies whether a Graph API version (e.g., v27.0) is accepted by graph.facebook.com
 * BEFORE activating live requests. Meta returns 400 OAuthException code 2500 ("An active access token
 * must be used...") on valid versions vs "Unknown path components" / "Unsupported get request" for invalid versions.
 */
export async function verifyWhatsappGraphApiVersionCompatibility(params: {
  version?: string;
  accessToken?: string;
  fetchImpl?: typeof fetch;
} = {}): Promise<WhatsappGraphCompatibilityResult> {
  const rawVersion = String(params.version || resolveWhatsappGraphApiVersion()).trim();
  const version = GRAPH_VERSION_RE.test(rawVersion)
    ? rawVersion
    : PAANAGAM_WHATSAPP_CONFIG.defaultGraphApiVersion;
  const fetcher = params.fetchImpl || fetch;
  const checkedAt = new Date().toISOString();

  const endpoint = params.accessToken
    ? `https://graph.facebook.com/${version}/me?fields=id&access_token=${encodeURIComponent(params.accessToken)}`
    : `https://graph.facebook.com/${version}/me`;

  try {
    const res = await fetcher(endpoint, { method: 'GET', signal: AbortSignal.timeout(8000) });
    const json: any = await res.json().catch(() => ({}));
    const errMsg = String(json?.error?.message || '');
    const errCode = Number(json?.error?.code || 0);

    const unrecognizedPath =
      /unknown path components|unsupported version|invalid version|deprecated version/i.test(errMsg);
    const activeTokenRequired =
      !unrecognizedPath && (errCode === 2500 || /active access token must be used/i.test(errMsg));
    const compatible = (res.ok && !unrecognizedPath) || activeTokenRequired;

    return {
      version,
      compatible,
      httpStatus: res.status,
      detail: res.ok
        ? `Graph API ${version} responded HTTP ${res.status} and is compatible.`
        : activeTokenRequired
          ? `Graph API ${version} route recognized cleanly by Meta (awaiting active token).`
          : errMsg || `Graph API ${version} returned HTTP ${res.status}.`,
      checkedAt,
    };
  } catch (err: any) {
    return {
      version,
      compatible: false,
      httpStatus: null,
      detail: err?.message || `Unable to reach https://graph.facebook.com/${version}/me`,
      checkedAt,
    };
  }
}

export interface DiscoveredMetaAdAccount {
  id: string;
  accountId: string;
  name: string;
  accountStatus: number | null;
  currency: string | null;
  source: 'me_adaccounts' | 'business_owned_ad_accounts';
}

/**
 * Automatically discovers the authorized Meta Ad Account ID via Graph API.
 */
export async function discoverMetaAdAccounts(params: {
  accessToken: string;
  businessId?: string;
  graphVersion?: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  adAccounts: DiscoveredMetaAdAccount[];
  primaryAdAccount: DiscoveredMetaAdAccount | null;
  error: string | null;
}> {
  const accessToken = String(params.accessToken || '').trim();
  if (!accessToken) {
    return { adAccounts: [], primaryAdAccount: null, error: 'Missing Meta access token.' };
  }
  const version = GRAPH_VERSION_RE.test(String(params.graphVersion || ''))
    ? String(params.graphVersion)
    : NAMAKKAL_MARKET_META_CONFIG.graphApiVersion;
  const businessId = String(params.businessId || NAMAKKAL_MARKET_META_CONFIG.businessId).trim();
  const fetcher = params.fetchImpl || fetch;

  const seen = new Map<string, DiscoveredMetaAdAccount>();
  let lastError: string | null = null;

  const collect = async (url: string, source: DiscoveredMetaAdAccount['source']) => {
    try {
      const res = await fetcher(url, { signal: AbortSignal.timeout(8000) });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || json?.error) {
        lastError = String(json?.error?.message || `HTTP ${res.status}`);
        return;
      }
      const rows = Array.isArray(json?.data) ? json.data : [];
      for (const row of rows) {
        const rawId = String(row?.id || '').trim();
        const accountId = String(row?.account_id || rawId.replace(/^act_/i, '')).trim();
        const id = rawId.startsWith('act_') ? rawId : accountId ? `act_${accountId}` : rawId;
        if (!id || seen.has(id)) continue;
        seen.set(id, {
          id,
          accountId: accountId || id.replace(/^act_/i, ''),
          name: String(row?.name || `Ad Account ${accountId || id}`).trim(),
          accountStatus: typeof row?.account_status === 'number' ? row.account_status : null,
          currency: row?.currency ? String(row.currency) : null,
          source,
        });
      }
    } catch (err: any) {
      lastError = err?.message || 'Ad account discovery request failed.';
    }
  };

  await collect(
    `https://graph.facebook.com/${version}/me/adaccounts?fields=id,account_id,name,account_status,currency&limit=25&access_token=${encodeURIComponent(accessToken)}`,
    'me_adaccounts'
  );

  if (seen.size === 0 && NUMERIC_META_ID_RE.test(businessId)) {
    await collect(
      `https://graph.facebook.com/${version}/${encodeURIComponent(businessId)}/owned_ad_accounts?fields=id,account_id,name,account_status,currency&limit=25&access_token=${encodeURIComponent(accessToken)}`,
      'business_owned_ad_accounts'
    );
  }

  const adAccounts = Array.from(seen.values());
  const activeFirst =
    adAccounts.find((a) => a.accountStatus === 1) || adAccounts[0] || null;
  return {
    adAccounts,
    primaryAdAccount: activeFirst,
    error: adAccounts.length > 0 ? null : lastError,
  };
}

/**
 * Verifies & decodes Meta's `signed_request` for permanent Data Deletion Callback URL
 * across BOTH Meta apps (Namakkal Market and Paanagam Messaging).
 */
export function verifyMetaSignedRequest(params: {
  signedRequest: string;
  metaAppSecret?: string;
  whatsappMetaAppSecret?: string;
}): {
  valid: boolean;
  app: 'namakkal_market' | 'paanagam_messaging' | null;
  payload: Record<string, any> | null;
  reason: string;
} {
  const raw = String(params.signedRequest || '').trim();
  const parts = raw.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, app: null, payload: null, reason: 'Malformed signed_request' };
  }

  const [encodedSig, encodedPayload] = parts;
  const decodeB64Url = (input: string) => {
    const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
    const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
    return Buffer.from(normalized + pad, 'base64');
  };

  let sigBuf: Buffer;
  let payloadJson: Record<string, any>;
  try {
    sigBuf = decodeB64Url(encodedSig);
    payloadJson = JSON.parse(decodeB64Url(encodedPayload).toString('utf8'));
  } catch {
    return { valid: false, app: null, payload: null, reason: 'Invalid signed_request encoding' };
  }

  const candidates: Array<{ app: 'namakkal_market' | 'paanagam_messaging'; secret: string }> = [];
  const metaSecret = String(params.metaAppSecret ?? process.env.META_APP_SECRET ?? '').trim();
  const waSecret = String(
    params.whatsappMetaAppSecret ?? process.env.WHATSAPP_META_APP_SECRET ?? ''
  ).trim();
  if (metaSecret) candidates.push({ app: 'namakkal_market', secret: metaSecret });
  if (waSecret) candidates.push({ app: 'paanagam_messaging', secret: waSecret });

  if (candidates.length === 0) {
    return {
      valid: false,
      app: null,
      payload: null,
      reason: 'Server app secrets are not configured for Meta signed_request verification.',
    };
  }

  for (const candidate of candidates) {
    const expected = crypto.createHmac('sha256', candidate.secret).update(encodedPayload).digest();
    if (expected.length === sigBuf.length && crypto.timingSafeEqual(expected, sigBuf)) {
      return {
        valid: true,
        app: candidate.app,
        payload: payloadJson,
        reason: `Verified signed_request for ${candidate.app}.`,
      };
    }
  }

  return {
    valid: false,
    app: null,
    payload: null,
    reason: 'Invalid signed_request HMAC-SHA256 signature.',
  };
}
