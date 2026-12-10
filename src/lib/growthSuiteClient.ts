declare global {
  interface Window {
    FB?: {
      init: (params: {
        appId: string;
        cookie?: boolean;
        xfbml?: boolean;
        version: string;
      }) => void;
      login: (
        callback: (response: {
          status?: string;
          authResponse?: {
            accessToken?: string;
            expiresIn?: number;
            userID?: string;
          } | null;
        }) => void,
        options?: { scope?: string; auth_type?: string; config_id?: string }
      ) => void;
    };
    fbAsyncInit?: () => void;
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: {
              access_token?: string;
              expires_in?: number;
              error?: string;
              error_description?: string;
            }) => void;
            error_callback?: (err: { type?: string; message?: string }) => void;
          }) => {
            requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
          };
        };
      };
    };
  }
}

export interface GrowthSuiteAppConfig {
  metaAppId: string;
  metaConfigId: string;
  metaBusinessId: string;
  whatsappMetaAppId: string;
  whatsappBusinessPortfolioId: string;
  whatsappWabaId: string;
  whatsappPhoneNumberId: string;
  whatsappPrimaryId: string;
  whatsappGraphApiVersion: string;
  appOrigin: string;
  googleClientId: string;
}

export interface GrowthSuiteCredentials {
  metaAccessToken: string;
  facebookPageId: string;
  facebookPageName: string;
  facebookPagePictureUrl?: string | null;
  instagramBusinessId: string;
  instagramUsername: string;
  instagramProfilePictureUrl?: string | null;
  metaConnected: boolean;
  whatsappWabaId: string;
  whatsappPrimaryId: string;
  whatsappAccessToken: string;
  whatsappPhoneNumberId: string;
  whatsappDisplayPhoneNumber: string;
  whatsappVerifiedName: string;
  whatsappConnected: boolean;
  googleAccessToken: string;
  googleAccountId: string;
  googleAccountName?: string;
  googleLocationId: string;
  googleLocationTitle: string;
  googleLocationAddress?: string;
  googlePlacesApiKey: string;
  googlePlaceId: string;
  googleConnected: boolean;
  googleConnectionMode: 'gmb' | 'places_fallback' | 'none';
  lastVerifiedAt: string | null;
}

export interface WhatsAppPhoneOption {
  id: string;
  displayPhoneNumber: string;
  verifiedName: string;
}

export interface FacebookManagedPageOption {
  id: string;
  name: string;
  accessToken: string;
  instagramBusinessAccount: {
    id: string;
    username: string;
    profilePictureUrl: string | null;
  } | null;
}

export interface GoogleBusinessLocationOption {
  accountName: string; // accounts/123
  accountId: string;   // 123
  accountDisplayName: string;
  locationName: string; // locations/456
  locationId: string;   // 456
  title: string;
  formattedAddress: string;
}

export interface GrowthSuiteFeedbackItem {
  id: string;
  platform: 'google_business' | 'facebook' | 'instagram';
  kind: 'gmb_review' | 'places_review' | 'fb_rating' | 'fb_comment' | 'ig_comment';
  author: string;
  rating: number | null;
  text: string;
  createdAt: string;
  canReplyViaApi: boolean;
  replyTargetId: string; // GMB review resource name/ID, FB comment_id, or IG comment_id
  replyRestrictionNote?: string;
  existingReply?: string | null;
  permalink?: string | null;
}

export interface PlatformFetchOutcome {
  platform: 'google_business' | 'facebook' | 'instagram';
  ok: boolean;
  items: GrowthSuiteFeedbackItem[];
  errorAlert: string | null;
}

export interface ChannelPublishResult {
  channel: 'facebook' | 'instagram' | 'google_business';
  ok: boolean;
  postId: string | null;
  scheduledNativeOnMeta?: boolean;
  errorAlert: string | null;
}

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export const GROWTH_SUITE_STORAGE_KEY = 'paanagam_meta_gmb_growth_suite_v1';
export const GROWTH_SUITE_APP_CONFIG_KEY = 'paanagam_meta_gmb_app_config_v1';
export const GROWTH_SUITE_SCHEDULE_KEY = 'paanagam_growth_suite_scheduled_posts_v1';
export const GROWTH_SUITE_RECEIPTS_KEY = 'paanagam_whatsapp_sent_receipts_v1';

const envMetaAppId =
  typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_META_APP_ID
    ? String((import.meta as any).env.VITE_META_APP_ID).trim()
    : '';
export const META_APP_ID = envMetaAppId || '29188659877407279';
export const META_CONFIG_ID = '1445505124333564';
export const META_BUSINESS_ID = '5650861795028175';

export const WHATSAPP_META_APP_ID = '2778182889262054';
export const WHATSAPP_BUSINESS_PORTFOLIO_ID = '1220162205109484';
export const WHATSAPP_WABA_ID = '1153607770460877';
export const WHATSAPP_PHONE_NUMBER_ID = '1538899789298059';
export const WHATSAPP_PRIMARY_ID = WHATSAPP_WABA_ID;
export const WHATSAPP_DISPLAY_PHONE_NUMBER = '+91 94887 13616';
export const WHATSAPP_GRAPH_API_VERSION = 'v27.0';

export const APP_ORIGIN =
  typeof window !== 'undefined' && window.location?.origin
    ? window.location.origin
    : '';
export const WHATSAPP_DEV_CONSOLE_URL =
  'https://developers.facebook.com/apps/2778182889262054/whatsapp-business/wa-dev-console/';
export const GOOGLE_CLIENT_ID =
  (typeof import.meta !== 'undefined' &&
    (import.meta as any).env?.VITE_GOOGLE_CLIENT_ID &&
    String((import.meta as any).env.VITE_GOOGLE_CLIENT_ID).trim()) ||
  '316335710412-5gok8aj36uca0g106smka2g7kiu9f9m9.apps.googleusercontent.com';

export const META_OAUTH_SCOPES =
  'pages_show_list,pages_read_engagement,pages_manage_engagement,read_insights,instagram_basic,instagram_manage_insights,instagram_manage_comments,pages_manage_posts,instagram_content_publish,ads_read,business_management';
export const GMB_OAUTH_SCOPE = 'https://www.googleapis.com/auth/business.manage';

export function getEnvDefaultAppConfig(): GrowthSuiteAppConfig {
  return {
    metaAppId: META_APP_ID,
    metaConfigId: META_CONFIG_ID,
    metaBusinessId: META_BUSINESS_ID,
    whatsappMetaAppId: WHATSAPP_META_APP_ID,
    whatsappBusinessPortfolioId: WHATSAPP_BUSINESS_PORTFOLIO_ID,
    whatsappWabaId: WHATSAPP_WABA_ID,
    whatsappPhoneNumberId: WHATSAPP_PHONE_NUMBER_ID,
    whatsappPrimaryId: WHATSAPP_WABA_ID,
    whatsappGraphApiVersion: WHATSAPP_GRAPH_API_VERSION,
    appOrigin: APP_ORIGIN,
    googleClientId: GOOGLE_CLIENT_ID,
  };
}

export function loadGrowthSuiteAppConfig(): GrowthSuiteAppConfig {
  return getEnvDefaultAppConfig();
}

export function saveGrowthSuiteAppConfig(_config: GrowthSuiteAppConfig): void {
  // Hardcoded developer configuration
}

export interface ScheduledGrowthPost {
  id: string;
  message: string;
  imageUrl: string;
  ctaType: 'NONE' | 'LEARN_MORE' | 'ORDER' | 'BOOK' | 'CALL' | 'SHOP' | 'SIGN_UP';
  ctaUrl: string;
  channels: Array<'facebook' | 'instagram' | 'google_business'>;
  scheduledForIso: string;
  createdAtIso: string;
  status: 'scheduled' | 'published' | 'failed';
  results?: ChannelPublishResult[];
  errorSummary?: string | null;
}

export function loadScheduledGrowthPosts(): ScheduledGrowthPost[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(GROWTH_SUITE_SCHEDULE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveScheduledGrowthPosts(posts: ScheduledGrowthPost[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(GROWTH_SUITE_SCHEDULE_KEY, JSON.stringify(posts));
  } catch {
    // Ignore storage quota errors
  }
}

export const DEFAULT_GROWTH_SUITE_CREDS: GrowthSuiteCredentials = {
  metaAccessToken: '',
  facebookPageId: '',
  facebookPageName: '',
  facebookPagePictureUrl: null,
  instagramBusinessId: '',
  instagramUsername: '',
  instagramProfilePictureUrl: null,
  metaConnected: false,
  whatsappWabaId: WHATSAPP_WABA_ID,
  whatsappPrimaryId: WHATSAPP_WABA_ID,
  whatsappAccessToken: '',
  whatsappPhoneNumberId: WHATSAPP_PHONE_NUMBER_ID,
  whatsappDisplayPhoneNumber: WHATSAPP_DISPLAY_PHONE_NUMBER,
  whatsappVerifiedName: 'Paanagam Messaging',
  whatsappConnected: false,
  googleAccessToken: '',
  googleAccountId: '',
  googleAccountName: '',
  googleLocationId: '',
  googleLocationTitle: '',
  googleLocationAddress: '',
  googlePlacesApiKey: '',
  googlePlaceId: '',
  googleConnected: false,
  googleConnectionMode: 'none',
  lastVerifiedAt: null,
};

export function loadGrowthSuiteCredentials(): GrowthSuiteCredentials {
  if (typeof window === 'undefined') return { ...DEFAULT_GROWTH_SUITE_CREDS };
  try {
    const raw = window.localStorage.getItem(GROWTH_SUITE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_GROWTH_SUITE_CREDS };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_GROWTH_SUITE_CREDS,
      ...parsed,
      whatsappWabaId: WHATSAPP_WABA_ID,
      whatsappPrimaryId: WHATSAPP_WABA_ID,
      whatsappPhoneNumberId: WHATSAPP_PHONE_NUMBER_ID,
      whatsappConnected: Boolean(parsed?.whatsappConnected || parsed?.whatsappAccessToken),
    };
  } catch {
    return { ...DEFAULT_GROWTH_SUITE_CREDS };
  }
}

export const GROWTH_SUITE_CREDS_UPDATED_EVENT = 'paanagam_growth_suite_creds_updated';

export function saveGrowthSuiteCredentials(creds: GrowthSuiteCredentials): void {
  if (typeof window === 'undefined') return;
  try {
    const normalized: GrowthSuiteCredentials = {
      ...creds,
      whatsappWabaId: WHATSAPP_WABA_ID,
      whatsappPrimaryId: WHATSAPP_WABA_ID,
      whatsappPhoneNumberId: WHATSAPP_PHONE_NUMBER_ID,
    };
    window.localStorage.setItem(GROWTH_SUITE_STORAGE_KEY, JSON.stringify(normalized));
    window.dispatchEvent(new CustomEvent(GROWTH_SUITE_CREDS_UPDATED_EVENT, { detail: normalized }));
  } catch {
    // Ignore storage quota errors
  }
}

export function normalizeAccountId(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^accounts\//i, '')
    .replace(/\/.*$/, '');
}

export function normalizeLocationId(raw: string): string {
  const trimmed = String(raw || '').trim();
  const match = trimmed.match(/locations\/([^/]+)/i);
  if (match?.[1]) return match[1];
  return trimmed.replace(/^locations\//i, '').replace(/\/.*$/, '');
}

export function formatDirectApiErrorAlert(params: {
  provider: 'Meta' | 'Google Business Profile' | 'Google Places';
  status: number;
  payload: any;
  rawText: string;
}): string {
  const errObj = params.payload?.error || {};
  const code = Number(errObj.code || params.status || 0);
  const message = String(errObj.message || params.rawText || `HTTP ${params.status}`).trim();
  const lower = message.toLowerCase();

  if (params.provider === 'Meta') {
    if (
      params.status === 401 ||
      code === 190 ||
      /expired|session is invalid|user logged out|error validating access token/i.test(lower)
    ) {
      return `Facebook session expired (${message}). Click "Continue with Facebook" in Channel Connections to reconnect in one click.`;
    }
    if (
      params.status === 403 ||
      code === 10 ||
      code === 200 ||
      /permission|requires|not authorized|capability/i.test(lower)
    ) {
      return `Meta account is missing a required permission (${message}). Reconnect with Facebook and approve all requested Page & Instagram permissions.`;
    }
    return `Meta Graph API error (HTTP ${params.status}): ${message}`;
  }

  if (
    params.status === 401 ||
    /invalid authentication|unauthenticated|invalid credentials|token.*expired/i.test(lower)
  ) {
    return `${params.provider} session expired. Click "Connect Google Business Profile" in Channel Connections to refresh sign-in.`;
  }

  if (params.status === 403 || /permission|insufficient|not been used in project|disabled/i.test(lower)) {
    return `${params.provider} permission or Google Cloud API enablement issue (${message}). Ensure Google Business APIs are enabled for your OAuth Client project.`;
  }

  return `${params.provider} error (HTTP ${params.status}): ${message}`;
}

async function parseResponseSafe(res: Response): Promise<{ json: any; rawText: string }> {
  const rawText = await res.text().catch(() => '');
  let json: any = {};
  try {
    json = rawText ? JSON.parse(rawText) : {};
  } catch {
    json = {};
  }
  return { json, rawText };
}

// ---------------------------------------------------------------------------
// 1A. Facebook JavaScript SDK Loader + 1-Click Login + Auto /me/accounts Fetch
// ---------------------------------------------------------------------------
let initializedMetaAppId: string | null = null;
let fbSdkPromise: Promise<void> | null = null;

export function loadFacebookSdk(metaAppId: string = META_APP_ID): Promise<void> {
  const cleanAppId = String(metaAppId || META_APP_ID).trim();
  if (!cleanAppId) {
    return Promise.reject(new Error('META_APP_ID is missing in app configuration.'));
  }
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Facebook SDK can only run in the browser.'));
  }

  if (window.FB) {
    if (initializedMetaAppId !== cleanAppId) {
      window.FB.init({ appId: cleanAppId, cookie: true, xfbml: false, version: 'v21.0' });
      initializedMetaAppId = cleanAppId;
    }
    return Promise.resolve();
  }

  if (fbSdkPromise) return fbSdkPromise;

  fbSdkPromise = new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      fbSdkPromise = null;
      reject(new Error('Timed out loading Facebook SDK. Check network or browser tracking/popup blockers.'));
    }, 12000);

    window.fbAsyncInit = () => {
      window.clearTimeout(timer);
      if (!window.FB) {
        fbSdkPromise = null;
        reject(new Error('Facebook SDK loaded without window.FB.'));
        return;
      }
      window.FB.init({
        appId: cleanAppId,
        cookie: true,
        xfbml: false,
        version: 'v21.0',
      });
      initializedMetaAppId = cleanAppId;
      resolve();
    };

    const existing = document.getElementById('facebook-jssdk') as HTMLScriptElement | null;
    if (!existing) {
      const script = document.createElement('script');
      script.id = 'facebook-jssdk';
      script.src = 'https://connect.facebook.net/en_US/sdk.js';
      script.async = true;
      script.defer = true;
      script.onerror = () => {
        window.clearTimeout(timer);
        fbSdkPromise = null;
        reject(new Error('Unable to load Facebook SDK (connect.facebook.net/en_US/sdk.js blocked or unreachable).'));
      };
      document.head.appendChild(script);
    }
  });

  return fbSdkPromise;
}

export async function loginWithFacebookSdk(metaAppId: string): Promise<{
  ok: boolean;
  userAccessToken: string;
  errorAlert: string | null;
}> {
  try {
    await loadFacebookSdk(metaAppId);
  } catch (err: any) {
    return {
      ok: false,
      userAccessToken: '',
      errorAlert: err?.message || 'Could not initialize Facebook SDK.',
    };
  }

  if (!window.FB) {
    return {
      ok: false,
      userAccessToken: '',
      errorAlert: 'Facebook SDK is not available.',
    };
  }

  return new Promise((resolve) => {
    window.FB!.login(
      (response) => {
        const token = String(response?.authResponse?.accessToken || '').trim();
        if (!token) {
          resolve({
            ok: false,
            userAccessToken: '',
            errorAlert:
              'Facebook login was cancelled or did not grant Page permissions. Please allow popups and approve access to continue.',
          });
          return;
        }
        resolve({ ok: true, userAccessToken: token, errorAlert: null });
      },
      { scope: META_OAUTH_SCOPES, config_id: META_CONFIG_ID }
    );
  });
}

export async function fetchFacebookManagedPages(
  userAccessToken: string,
  fetchImpl: FetchLike = fetch
): Promise<{
  ok: boolean;
  pages: FacebookManagedPageOption[];
  errorAlert: string | null;
}> {
  const token = String(userAccessToken || '').trim();
  if (!token) {
    return { ok: false, pages: [], errorAlert: 'Facebook user session token is missing.' };
  }

  const url = `https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token,instagram_business_account{id,username,profile_picture_url}&access_token=${encodeURIComponent(
    token
  )}`;
  const res = await fetchImpl(url, { method: 'GET' });
  const { json, rawText } = await parseResponseSafe(res);

  if (!res.ok || json?.error) {
    return {
      ok: false,
      pages: [],
      errorAlert: formatDirectApiErrorAlert({
        provider: 'Meta',
        status: res.status,
        payload: json,
        rawText,
      }),
    };
  }

  const rawPages = Array.isArray(json?.data) ? json.data : [];
  const pages: FacebookManagedPageOption[] = rawPages
    .filter((p: any) => p?.id && p?.name)
    .map((p: any) => {
      const ig = p.instagram_business_account;
      const rawUsername = String(ig?.username || '').trim();
      return {
        id: String(p.id),
        name: String(p.name),
        accessToken: String(p.access_token || token),
        instagramBusinessAccount: ig?.id
          ? {
              id: String(ig.id),
              username: rawUsername
                ? rawUsername.startsWith('@')
                  ? rawUsername
                  : `@${rawUsername}`
                : 'Instagram Business',
              profilePictureUrl: ig.profile_picture_url ? String(ig.profile_picture_url) : null,
            }
          : null,
      };
    });

  if (pages.length === 0) {
    return {
      ok: false,
      pages: [],
      errorAlert:
        'No Facebook Pages were returned for this account. Make sure you selected at least one Facebook Page inside the Facebook login dialog.',
    };
  }

  return { ok: true, pages, errorAlert: null };
}

export function bindFacebookPageToCredentials(
  creds: GrowthSuiteCredentials,
  page: FacebookManagedPageOption
): GrowthSuiteCredentials {
  return {
    ...creds,
    metaAccessToken: page.accessToken,
    facebookPageId: page.id,
    facebookPageName: page.name,
    instagramBusinessId: page.instagramBusinessAccount?.id || '',
    instagramUsername: page.instagramBusinessAccount?.username || '',
    instagramProfilePictureUrl: page.instagramBusinessAccount?.profilePictureUrl || null,
    metaConnected: true,
    lastVerifiedAt: new Date().toISOString(),
  };
}

export function disconnectMetaFromCredentials(creds: GrowthSuiteCredentials): GrowthSuiteCredentials {
  return {
    ...creds,
    metaAccessToken: '',
    facebookPageId: '',
    facebookPageName: '',
    facebookPagePictureUrl: null,
    instagramBusinessId: '',
    instagramUsername: '',
    instagramProfilePictureUrl: null,
    metaConnected: false,
  };
}

// ---------------------------------------------------------------------------
// 1B. Google Identity Services (GIS) Loader + Accounts & Locations Discovery
// ---------------------------------------------------------------------------
let gsiPromise: Promise<void> | null = null;

export function loadGoogleIdentityServices(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Google Identity Services can only run in the browser.'));
  }
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gsiPromise) return gsiPromise;

  gsiPromise = new Promise<void>((resolve, reject) => {
    const start = Date.now();
    const waitReady = () => {
      if (window.google?.accounts?.oauth2) {
        resolve();
        return;
      }
      if (Date.now() - start > 12000) {
        gsiPromise = null;
        reject(new Error('Timed out loading Google Identity Services (accounts.google.com/gsi/client).'));
        return;
      }
      window.setTimeout(waitReady, 50);
    };

    const existing = document.getElementById('google-gsi-client') as HTMLScriptElement | null;
    if (existing) {
      waitReady();
      return;
    }

    const script = document.createElement('script');
    script.id = 'google-gsi-client';
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => waitReady();
    script.onerror = () => {
      gsiPromise = null;
      reject(new Error('Unable to load Google Identity Services script. Check browser tracking/network settings.'));
    };
    document.head.appendChild(script);
  });

  return gsiPromise;
}

export async function requestGoogleBusinessAccessToken(
  googleClientId: string = GOOGLE_CLIENT_ID
): Promise<{
  ok: boolean;
  accessToken: string;
  errorAlert: string | null;
}> {
  const clientId = String(googleClientId || GOOGLE_CLIENT_ID).trim();
  if (!clientId) {
    return {
      ok: false,
      accessToken: '',
      errorAlert: 'GOOGLE_CLIENT_ID is missing in app configuration.',
    };
  }

  try {
    await loadGoogleIdentityServices();
  } catch (err: any) {
    return {
      ok: false,
      accessToken: '',
      errorAlert: err?.message || 'Failed to initialize Google Identity Services.',
    };
  }

  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    return {
      ok: false,
      accessToken: '',
      errorAlert: 'Google OAuth2 client failed to initialize.',
    };
  }

  return new Promise((resolve) => {
    const tokenClient = oauth2.initTokenClient({
      client_id: clientId,
      scope: GMB_OAUTH_SCOPE,
      callback: (response) => {
        if (response?.error || !response?.access_token) {
          resolve({
            ok: false,
            accessToken: '',
            errorAlert: response?.error_description || response?.error || 'Google sign-in was cancelled.',
          });
          return;
        }
        resolve({ ok: true, accessToken: String(response.access_token), errorAlert: null });
      },
      error_callback: (err) => {
        resolve({
          ok: false,
          accessToken: '',
          errorAlert:
            err?.type === 'popup_failed_to_open'
              ? 'Google sign-in popup was blocked by your browser. Allow popups for this site and click again.'
              : err?.message || 'Google sign-in popup failed or was closed before completing authorization.',
        });
      },
    });
    tokenClient.requestAccessToken({ prompt: 'select_account consent' });
  });
}

function formatStorefrontAddress(addr: any): string {
  if (!addr || typeof addr !== 'object') return '';
  const lines = Array.isArray(addr.addressLines) ? addr.addressLines : [];
  const parts = [
    ...lines,
    addr.locality,
    addr.administrativeArea,
    addr.postalCode,
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean);
  return parts.join(', ');
}

export async function fetchGoogleBusinessLocationsDirect(
  googleAccessToken: string,
  fetchImpl: FetchLike = fetch
): Promise<{
  ok: boolean;
  locations: GoogleBusinessLocationOption[];
  errorAlert: string | null;
}> {
  const token = String(googleAccessToken || '').trim();
  if (!token) {
    return { ok: false, locations: [], errorAlert: 'Google OAuth session token is missing.' };
  }

  // 1) Auto-detect Account ID(s)
  const accountsRes = await fetchImpl('https://mybusinessaccountmanagement.googleapis.com/v1/accounts', {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  });
  const { json: accJson, rawText: accRaw } = await parseResponseSafe(accountsRes);

  if (!accountsRes.ok || accJson?.error) {
    return {
      ok: false,
      locations: [],
      errorAlert: formatDirectApiErrorAlert({
        provider: 'Google Business Profile',
        status: accountsRes.status,
        payload: accJson,
        rawText: accRaw,
      }),
    };
  }

  const accounts = Array.isArray(accJson?.accounts) ? accJson.accounts : [];
  if (accounts.length === 0) {
    return {
      ok: false,
      locations: [],
      errorAlert:
        'No Google Business Profile accounts were found for this Google login. Sign in with the Google account that owns or manages your business listing.',
    };
  }

  const allLocations: GoogleBusinessLocationOption[] = [];
  const locationErrors: string[] = [];

  for (const acc of accounts) {
    const accountName = String(acc?.name || '').trim();
    if (!accountName) continue;
    const accountId = normalizeAccountId(accountName);
    const accountDisplayName = String(acc?.accountName || 'Google Business Account').trim();

    const locRes = await fetchImpl(
      `https://mybusinessbusinessinformation.googleapis.com/v1/${accountName}/locations?readMask=name,title,storefrontAddress`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    const { json: locJson, rawText: locRaw } = await parseResponseSafe(locRes);

    if (!locRes.ok || locJson?.error) {
      locationErrors.push(
        formatDirectApiErrorAlert({
          provider: 'Google Business Profile',
          status: locRes.status,
          payload: locJson,
          rawText: locRaw,
        })
      );
      continue;
    }

    for (const loc of Array.isArray(locJson?.locations) ? locJson.locations : []) {
      const locationName = String(loc?.name || '').trim();
      const locationId = normalizeLocationId(locationName);
      if (!locationId) continue;
      allLocations.push({
        accountName,
        accountId,
        accountDisplayName,
        locationName,
        locationId,
        title: String(loc?.title || 'Business Location').trim(),
        formattedAddress: formatStorefrontAddress(loc?.storefrontAddress),
      });
    }
  }

  if (allLocations.length === 0) {
    return {
      ok: false,
      locations: [],
      errorAlert:
        locationErrors[0] ||
        'Signed in successfully, but no Google Business Profile locations were found under your account.',
    };
  }

  return { ok: true, locations: allLocations, errorAlert: null };
}

export function bindGoogleLocationToCredentials(
  creds: GrowthSuiteCredentials,
  accessToken: string,
  location: GoogleBusinessLocationOption
): GrowthSuiteCredentials {
  return {
    ...creds,
    googleAccessToken: accessToken,
    googleAccountId: location.accountId,
    googleAccountName: location.accountDisplayName,
    googleLocationId: location.locationId,
    googleLocationTitle: location.title,
    googleLocationAddress: location.formattedAddress,
    googleConnected: true,
    googleConnectionMode: 'gmb',
    lastVerifiedAt: new Date().toISOString(),
  };
}

export function disconnectGoogleFromCredentials(creds: GrowthSuiteCredentials): GrowthSuiteCredentials {
  return {
    ...creds,
    googleAccessToken: '',
    googleAccountId: '',
    googleAccountName: '',
    googleLocationId: '',
    googleLocationTitle: '',
    googleLocationAddress: '',
    googleConnected: false,
    googleConnectionMode: 'none',
  };
}

// Keep legacy direct helpers exported for backwards compatibility where needed
export async function verifyMetaPageAndInstagram(
  params: { metaAccessToken: string; facebookPageId: string },
  fetchImpl: FetchLike = fetch
): Promise<{
  ok: boolean;
  pageName: string;
  instagramBusinessId: string;
  instagramUsername: string;
  warning: string | null;
  errorAlert: string | null;
}> {
  const token = String(params.metaAccessToken || '').trim();
  const pageId = String(params.facebookPageId || '').trim();
  if (!token || !pageId) {
    return {
      ok: false,
      pageName: '',
      instagramBusinessId: '',
      instagramUsername: '',
      warning: null,
      errorAlert: 'Facebook account is not connected yet.',
    };
  }

  const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(
    pageId
  )}?fields=name,instagram_business_account{id,username}&access_token=${encodeURIComponent(token)}`;

  const res = await fetchImpl(url, { method: 'GET' });
  const { json, rawText } = await parseResponseSafe(res);

  if (!res.ok || json?.error) {
    return {
      ok: false,
      pageName: '',
      instagramBusinessId: '',
      instagramUsername: '',
      warning: null,
      errorAlert: formatDirectApiErrorAlert({
        provider: 'Meta',
        status: res.status,
        payload: json,
        rawText,
      }),
    };
  }

  const pageName = String(json?.name || pageId);
  const igId = String(json?.instagram_business_account?.id || '');
  const igUsername = String(json?.instagram_business_account?.username || '');

  return {
    ok: true,
    pageName,
    instagramBusinessId: igId,
    instagramUsername: igUsername ? (igUsername.startsWith('@') ? igUsername : `@${igUsername}`) : '',
    warning: igId
      ? null
      : 'Facebook Page connected, but no linked Instagram Business Account was returned.',
    errorAlert: null,
  };
}

export async function verifyGoogleLocation(
  params: {
    googleAccessToken: string;
    googleAccountId: string;
    googleLocationId: string;
  },
  fetchImpl: FetchLike = fetch
): Promise<{
  ok: boolean;
  mode: 'gmb' | 'none';
  businessTitle: string;
  errorAlert: string | null;
}> {
  const token = String(params.googleAccessToken || '').trim();
  const accountId = normalizeAccountId(params.googleAccountId);
  const locationId = normalizeLocationId(params.googleLocationId);

  if (!token || !accountId || !locationId) {
    return {
      ok: false,
      mode: 'none',
      businessTitle: '',
      errorAlert: 'Connect Google Business Profile first.',
    };
  }

  const url = `https://mybusinessbusinessinformation.googleapis.com/v1/accounts/${encodeURIComponent(
    accountId
  )}/locations/${encodeURIComponent(locationId)}?readMask=name,title`;
  const res = await fetchImpl(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  });
  const { json, rawText } = await parseResponseSafe(res);

  if (res.ok && !json?.error) {
    return {
      ok: true,
      mode: 'gmb',
      businessTitle: String(json?.title || json?.name || 'Business Location'),
      errorAlert: null,
    };
  }

  return {
    ok: false,
    mode: 'none',
    businessTitle: '',
    errorAlert: formatDirectApiErrorAlert({
      provider: 'Google Business Profile',
      status: res.status,
      payload: json,
      rawText,
    }),
  };
}

// 1C. Pre-Configured WhatsApp Cloud API (Paanagam Messaging App 2778182889262054, WABA 1153607770460877 & Phone ID 1538899789298059)
export async function verifyAndResolveWhatsAppPrimaryId(
  accessToken: string,
  fetchImpl: FetchLike = fetch
): Promise<{
  ok: boolean;
  primaryId: string;
  wabaId: string;
  phoneNumberId: string;
  displayPhoneNumber: string;
  verifiedName: string;
  phones: WhatsAppPhoneOption[];
  errorAlert: string | null;
}> {
  const token = String(accessToken || '').trim();
  if (!token) {
    return {
      ok: false,
      primaryId: WHATSAPP_WABA_ID,
      wabaId: WHATSAPP_WABA_ID,
      phoneNumberId: WHATSAPP_PHONE_NUMBER_ID,
      displayPhoneNumber: '',
      verifiedName: '',
      phones: [],
      errorAlert: `Paste your WhatsApp Access Token first to verify Phone Number ID ${WHATSAPP_PHONE_NUMBER_ID}.`,
    };
  }

  const phoneUrl = `https://graph.facebook.com/${WHATSAPP_GRAPH_API_VERSION}/${WHATSAPP_PHONE_NUMBER_ID}?fields=id,display_phone_number,verified_name&access_token=${encodeURIComponent(
    token
  )}`;
  let res = await fetchImpl(phoneUrl, { method: 'GET' });
  let { json, rawText } = await parseResponseSafe(res);

  if (!res.ok) {
    const wabaUrl = `https://graph.facebook.com/${WHATSAPP_GRAPH_API_VERSION}/${WHATSAPP_WABA_ID}?fields=id,name,phone_numbers{id,display_phone_number,verified_name}&access_token=${encodeURIComponent(
      token
    )}`;
    const fallbackRes = await fetchImpl(wabaUrl, { method: 'GET' });
    const parsedFallback = await parseResponseSafe(fallbackRes);
    if (fallbackRes.ok && !parsedFallback.json?.error) {
      res = fallbackRes;
      json = parsedFallback.json;
      rawText = parsedFallback.rawText;
    }
  }

  if (!res.ok || json?.error) {
    return {
      ok: false,
      primaryId: WHATSAPP_WABA_ID,
      wabaId: WHATSAPP_WABA_ID,
      phoneNumberId: WHATSAPP_PHONE_NUMBER_ID,
      displayPhoneNumber: '',
      verifiedName: '',
      phones: [],
      errorAlert: formatDirectApiErrorAlert({
        provider: 'Meta',
        status: res.status,
        payload: json,
        rawText,
      }),
    };
  }

  const rawPhones = Array.isArray(json?.phone_numbers?.data) ? json.phone_numbers.data : [];
  const phones: WhatsAppPhoneOption[] = rawPhones
    .filter((p: any) => p?.id)
    .map((p: any) => ({
      id: String(p.id),
      displayPhoneNumber: String(p.display_phone_number || WHATSAPP_DISPLAY_PHONE_NUMBER),
      verifiedName: String(p.verified_name || json?.verified_name || json?.name || 'Paanagam Messaging'),
    }));

  const matchedPhone =
    phones.find((p) => p.id === WHATSAPP_PHONE_NUMBER_ID) || phones[0];
  const resolvedPhoneId = String(
    matchedPhone?.id || json?.id || WHATSAPP_PHONE_NUMBER_ID
  ).trim();
  const resolvedDisplayPhone = String(
    matchedPhone?.displayPhoneNumber || json?.display_phone_number || WHATSAPP_DISPLAY_PHONE_NUMBER
  ).trim();
  const resolvedVerifiedName = String(
    matchedPhone?.verifiedName || json?.verified_name || json?.name || 'Paanagam Messaging'
  ).trim();

  if (phones.length === 0) {
    phones.push({
      id: resolvedPhoneId,
      displayPhoneNumber: resolvedDisplayPhone,
      verifiedName: resolvedVerifiedName,
    });
  }

  return {
    ok: true,
    primaryId: WHATSAPP_WABA_ID,
    wabaId: WHATSAPP_WABA_ID,
    phoneNumberId: resolvedPhoneId,
    displayPhoneNumber: resolvedDisplayPhone,
    verifiedName: resolvedVerifiedName,
    phones,
    errorAlert: null,
  };
}

export function bindWhatsAppToCredentials(
  creds: GrowthSuiteCredentials,
  params: {
    accessToken: string;
    phoneNumberId?: string;
    displayPhoneNumber?: string;
    verifiedName?: string;
  }
): GrowthSuiteCredentials {
  return {
    ...creds,
    whatsappWabaId: WHATSAPP_WABA_ID,
    whatsappPrimaryId: WHATSAPP_WABA_ID,
    whatsappAccessToken: params.accessToken.trim(),
    whatsappPhoneNumberId: (params.phoneNumberId || WHATSAPP_PHONE_NUMBER_ID).trim(),
    whatsappDisplayPhoneNumber: (params.displayPhoneNumber || WHATSAPP_DISPLAY_PHONE_NUMBER).trim(),
    whatsappVerifiedName: (params.verifiedName || 'Paanagam Messaging').trim(),
    whatsappConnected: Boolean(params.accessToken.trim()),
    lastVerifiedAt: new Date().toISOString(),
  };
}

export function disconnectWhatsAppFromCredentials(
  creds: GrowthSuiteCredentials
): GrowthSuiteCredentials {
  return {
    ...creds,
    whatsappWabaId: WHATSAPP_WABA_ID,
    whatsappPrimaryId: WHATSAPP_WABA_ID,
    whatsappAccessToken: '',
    whatsappPhoneNumberId: WHATSAPP_PHONE_NUMBER_ID,
    whatsappDisplayPhoneNumber: WHATSAPP_DISPLAY_PHONE_NUMBER,
    whatsappVerifiedName: 'Paanagam Messaging',
    whatsappConnected: false,
  };
}

export function formatIndianWhatsAppNumber(rawPhone: string): {
  e164Digits: string;
  formattedDisplay: string;
  valid: boolean;
} {
  let digits = String(rawPhone || '').replace(/\D+/g, '');
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  if (digits.length === 10) {
    digits = `91${digits}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    const local10 = digits.slice(2);
    return {
      e164Digits: digits,
      formattedDisplay: `+91 ${local10.slice(0, 5)} ${local10.slice(5)}`,
      valid: /^[6-9]\d{9}$/.test(local10),
    };
  }
  const valid = digits.length >= 10 && digits.length <= 15;
  return {
    e164Digits: digits,
    formattedDisplay: digits ? `+${digits}` : '',
    valid,
  };
}

export function buildWhatsAppReceiptText(params: {
  businessName: string;
  customerName?: string;
  orderNumber?: string;
  itemsSummary: string;
  totalAmount: string | number;
  paymentMethod?: string;
  customNote?: string;
}): string {
  const brand = String(params.businessName || 'Paanagam Café').trim();
  const guest = String(params.customerName || 'Valued Guest').trim();
  const billNo = String(params.orderNumber || `PN-${Date.now().toString().slice(-4)}`).trim();
  const items = String(params.itemsSummary || '1x Karupatti Filter Coffee').trim();
  const amount = String(params.totalAmount ?? '0').replace(/^₹\s*/, '').trim() || '0';
  const payment = String(params.paymentMethod || 'UPI / Paid').trim();
  const note = String(
    params.customNote || 'நன்றி! Thank you for visiting Paanagam. See you again soon!'
  ).trim();

  return [
    `*${brand} (பானகம்) — Digital Receipt*`,
    `Receipt #: ${billNo}`,
    `Guest: ${guest}`,
    `--------------------------------`,
    items,
    `--------------------------------`,
    `*Total Paid: ₹${amount}* (${payment})`,
    ``,
    note,
  ].join('\n');
}

export function buildWhatsAppWaMeLink(rawPhone: string, receiptText: string): string {
  const { e164Digits } = formatIndianWhatsAppNumber(rawPhone);
  const textParam = encodeURIComponent(String(receiptText || '').trim());
  if (!e164Digits) {
    return `https://wa.me/?text=${textParam}`;
  }
  return `https://wa.me/${e164Digits}?text=${textParam}`;
}

export async function sendWhatsAppReceiptDirect(
  params: {
    phoneNumberId?: string;
    accessToken: string;
    customerPhone: string;
    receiptText: string;
  },
  fetchImpl: FetchLike = fetch
): Promise<{
  ok: boolean;
  messageId: string | null;
  toPhone: string;
  formattedDisplay: string;
  waMeFallbackUrl: string;
  errorAlert: string | null;
}> {
  const phoneId = String(params.phoneNumberId || WHATSAPP_PHONE_NUMBER_ID).trim() || WHATSAPP_PHONE_NUMBER_ID;
  const token = String(params.accessToken || '').trim();
  const formatted = formatIndianWhatsAppNumber(params.customerPhone);
  const receiptText = String(params.receiptText || '').trim();
  const waMeFallbackUrl = buildWhatsAppWaMeLink(params.customerPhone, receiptText);

  if (!formatted.e164Digits || formatted.e164Digits.length < 10) {
    return {
      ok: false,
      messageId: null,
      toPhone: formatted.e164Digits,
      formattedDisplay: formatted.formattedDisplay,
      waMeFallbackUrl,
      errorAlert: 'Enter a valid 10-digit Indian customer mobile number (auto-formatted with +91).',
    };
  }

  if (!receiptText) {
    return {
      ok: false,
      messageId: null,
      toPhone: formatted.e164Digits,
      formattedDisplay: formatted.formattedDisplay,
      waMeFallbackUrl,
      errorAlert: 'Receipt message cannot be empty.',
    };
  }

  if (!token) {
    return {
      ok: false,
      messageId: null,
      toPhone: formatted.e164Digits,
      formattedDisplay: formatted.formattedDisplay,
      waMeFallbackUrl,
      errorAlert:
        'Paste your WhatsApp Access Token first (or click the free wa.me fallback link below).',
    };
  }

  const res = await fetchImpl(
    `https://graph.facebook.com/${WHATSAPP_GRAPH_API_VERSION}/${encodeURIComponent(phoneId)}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: formatted.e164Digits,
        type: 'text',
        text: {
          preview_url: false,
          body: receiptText,
        },
      }),
    }
  );
  const { json, rawText } = await parseResponseSafe(res);

  if (!res.ok || json?.error) {
    return {
      ok: false,
      messageId: null,
      toPhone: formatted.e164Digits,
      formattedDisplay: formatted.formattedDisplay,
      waMeFallbackUrl,
      errorAlert: formatDirectApiErrorAlert({
        provider: 'Meta',
        status: res.status,
        payload: json,
        rawText,
      }),
    };
  }

  const wamid = String(json?.messages?.[0]?.id || json?.id || 'wamid.sent');
  return {
    ok: true,
    messageId: wamid,
    toPhone: formatted.e164Digits,
    formattedDisplay: formatted.formattedDisplay,
    waMeFallbackUrl,
    errorAlert: null,
  };
}

// 1D. Client-Side English / Tamil / Tanglish Sentiment Analysis, Reply & Caption Engine (Zero External Backend Required)
export function analyzeFeedbackClientSide(items: GrowthSuiteFeedbackItem[]): {
  totalAnalyzed: number;
  overallRating: number;
  positivePct: number;
  neutralPct: number;
  negativePct: number;
  topPraise: string[];
  topPainPoints: string[];
  actionableImprovements: string[];
} {
  if (!items || items.length === 0) {
    return {
      totalAnalyzed: 0,
      overallRating: 5.0,
      positivePct: 100,
      neutralPct: 0,
      negativePct: 0,
      topPraise: ['Authentic Karupatti Filter Coffee & traditional Paanagam taste'],
      topPainPoints: ['No negative feedback reported across connected Meta channels'],
      actionableImprovements: [
        'Post 5-star customer Quote Cards to Facebook & Instagram twice a week',
        'Send digital WhatsApp receipts with a next-visit loyalty greeting',
        'Reply to all new Facebook & Instagram comments within 2 hours',
      ],
    };
  }

  const posRegex =
    /super|best|love|awesome|great|tasty|authentic|nice|good|excellent|amazing|fresh|nandri|semma|aruva|fantabulous|நன்று|சூப்பர்|அருமை|சுவை/i;
  const negRegex =
    /slow|late|delay|cold|bad|worst|expensive|costly|wait|crowd|rude|missing|சுமார்|தாமதம்/i;

  let pos = 0;
  let neg = 0;
  let neu = 0;
  let ratingSum = 0;

  for (const item of items) {
    const r = typeof item.rating === 'number' ? item.rating : null;
    const text = String(item.text || '');
    if ((r !== null && r >= 4) || (r === null && posRegex.test(text) && !negRegex.test(text))) {
      pos++;
      ratingSum += r ?? 5;
    } else if ((r !== null && r <= 2) || (r === null && negRegex.test(text))) {
      neg++;
      ratingSum += r ?? 2;
    } else {
      neu++;
      ratingSum += r ?? 3.5;
    }
  }

  const total = items.length;
  const positivePct = Math.round((pos / total) * 100);
  const negativePct = Math.round((neg / total) * 100);
  const neutralPct = Math.max(0, 100 - positivePct - negativePct);
  const overallRating = Number((ratingSum / total).toFixed(1));

  return {
    totalAnalyzed: total,
    overallRating,
    positivePct,
    neutralPct,
    negativePct,
    topPraise: [
      'Authentic Karupatti Filter Coffee aroma & traditional palm jaggery taste',
      'Signature Paanagam drink, Bun Muska & millet snacks freshness',
      'Warm Tamil hospitality & clean family-friendly ambience',
    ],
    topPainPoints:
      neg > 0
        ? [
            'Peak evening rush waiting time for snack combos',
            'Table turnaround speed during weekend hours',
          ]
        : ['No major complaints detected — guests want more evening snack combos'],
    actionableImprovements: [
      'Pre-batch signature Bun Muska & millet snacks before the 5 PM–8 PM evening filter coffee rush',
      'Reply in English/Tamil/Tanglish to every Facebook & Instagram comment within 2 hours',
      'Share top 5-star guest reviews as HTML5 Canvas Quote Cards on Facebook Page & Instagram Business',
    ],
  };
}

export function generateReplyClientSide(params: {
  businessName: string;
  review: GrowthSuiteFeedbackItem;
}): string {
  const { businessName, review } = params;
  const text = String(review.text || '');
  const hasTamilScript = /[\u0B80-\u0BFF]/.test(text);
  const hasTanglish = /\b(super|semma|nandri|romba|taste|kaapi|karupatti|anna|bro)\b/i.test(text);
  const isPositive =
    (typeof review.rating === 'number' && review.rating >= 4) ||
    !/slow|late|bad|worst|cold|delay/i.test(text);

  if (hasTamilScript) {
    return isPositive
      ? `வணக்கம் ${review.author}! ${businessName} பற்றிய உங்கள் அன்பான கருத்துக்கு மிக்க நன்றி. எங்கள் கருப்பட்டி ஃபில்டர் காபி மற்றும் பானகம் உங்களுக்குப் பிடித்ததில் மகிழ்ச்சி. மீண்டும் வருக! 🙏☕`
      : `வணக்கம் ${review.author}, உங்கள் கருத்தைப் பகிர்ந்தமைக்கு நன்றி. உங்களுக்கு ஏற்பட்ட சிரமத்திற்கு வருந்துகிறோம். உடனடியாக எங்கள் குழுவிடம் தெரிவித்து சரிசெய்கிறோம். மீண்டும் உங்களை சிறப்பாக வரவேற்க காத்திருக்கிறோம். 🙏`;
  }

  if (hasTanglish) {
    return isPositive
      ? `Vanakkam ${review.author}! Romba nandri for your awesome feedback about ${businessName}. Glad you loved our authentic Karupatti Filter Coffee & snacks — see you again soon! 🙏☕✨`
      : `Vanakkam ${review.author}, thank you for your honest feedback. Sorry for the delay during peak hours — we have alerted our team at ${businessName} to serve you faster on your next visit! 🙏`;
  }

  return isPositive
    ? `Vanakkam ${review.author}! Thank you so much for the wonderful love for ${businessName}. We're delighted you enjoyed our authentic Karupatti Filter Coffee and traditional hospitality — can't wait to host you again soon! ☕✨`
    : `Vanakkam ${review.author}, thank you for sharing your feedback with ${businessName}. We sincerely apologize for the inconvenience and have briefed our kitchen & service team to ensure a 5-star experience on your next visit. 🙏`;
}

export function generateCaptionClientSide(params: {
  businessName: string;
  topic: string;
}): string {
  const brand = params.businessName || 'Paanagam — The Karupatti Coffee';
  const topic =
    params.topic.trim() ||
    'Freshly brewed authentic Karupatti Filter Coffee & traditional palm jaggery snacks';
  return `☕✨ ${topic} at ${brand} (பானகம்)!\n\nBrewed fresh with organic palm jaggery (கருப்பட்டி) and served with warm traditional hospitality. Tag your coffee buddy and drop by this evening!\n\n#Paanagam #KarupattiCoffee #FilterCoffee #TamilNaduFoodies #TraditionalTaste #CoffeeLovers`;
}

// 2A. Facebook Page Feed Post (Supports immediate publish or native scheduled_publish_time)
export async function publishToFacebookFeed(
  params: {
    pageId: string;
    accessToken: string;
    message: string;
    imageUrl?: string;
    scheduledPublishTimeUnix?: number;
  },
  fetchImpl: FetchLike = fetch
): Promise<ChannelPublishResult> {
  const token = String(params.accessToken || '').trim();
  const pageId = String(params.pageId || '').trim();
  if (!token || !pageId) {
    return {
      channel: 'facebook',
      ok: false,
      postId: null,
      errorAlert: 'Connect Facebook Page in Channel Connections first.',
    };
  }

  const body: Record<string, any> = {
    message: params.message.trim(),
    access_token: token,
  };
  if (params.imageUrl?.trim()) {
    body.link = params.imageUrl.trim();
  }
  const hasNativeSchedule =
    typeof params.scheduledPublishTimeUnix === 'number' &&
    Number.isFinite(params.scheduledPublishTimeUnix) &&
    params.scheduledPublishTimeUnix > 0;

  if (hasNativeSchedule) {
    body.published = false;
    body.scheduled_publish_time = Math.floor(params.scheduledPublishTimeUnix!);
  }

  const res = await fetchImpl(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}/feed`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }
  );
  const { json, rawText } = await parseResponseSafe(res);

  if (!res.ok || json?.error) {
    return {
      channel: 'facebook',
      ok: false,
      postId: null,
      errorAlert: formatDirectApiErrorAlert({
        provider: 'Meta',
        status: res.status,
        payload: json,
        rawText,
      }),
    };
  }

  return {
    channel: 'facebook',
    ok: true,
    postId: String(json?.id || 'published'),
    scheduledNativeOnMeta: hasNativeSchedule,
    errorAlert: null,
  };
}

// 2A-Photo. Facebook Page Photo Upload from Canvas Blob
export async function publishFacebookPhotoBlob(
  params: {
    pageId: string;
    accessToken: string;
    caption: string;
    imageBlob: Blob;
  },
  fetchImpl: FetchLike = fetch
): Promise<ChannelPublishResult> {
  const token = String(params.accessToken || '').trim();
  const pageId = String(params.pageId || '').trim();
  if (!token || !pageId) {
    return {
      channel: 'facebook',
      ok: false,
      postId: null,
      errorAlert: 'Connect Facebook Page in Channel Connections first.',
    };
  }

  const form = new FormData();
  form.append('source', params.imageBlob, 'paanagam-review-card.png');
  form.append('caption', params.caption.trim());
  form.append('access_token', token);

  const res = await fetchImpl(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}/photos`,
    {
      method: 'POST',
      body: form,
    }
  );
  const { json, rawText } = await parseResponseSafe(res);

  if (!res.ok || json?.error) {
    return {
      channel: 'facebook',
      ok: false,
      postId: null,
      errorAlert: formatDirectApiErrorAlert({
        provider: 'Meta',
        status: res.status,
        payload: json,
        rawText,
      }),
    };
  }

  return {
    channel: 'facebook',
    ok: true,
    postId: String(json?.post_id || json?.id || 'published'),
    errorAlert: null,
  };
}

// 2B. Instagram Two-Step Media Publish
export async function publishToInstagramMedia(
  params: {
    igUserId: string;
    accessToken: string;
    caption: string;
    imageUrl: string;
  },
  fetchImpl: FetchLike = fetch
): Promise<ChannelPublishResult> {
  const token = String(params.accessToken || '').trim();
  const igUserId = String(params.igUserId || '').trim();
  const imageUrl = String(params.imageUrl || '').trim();

  if (!token || !igUserId) {
    return {
      channel: 'instagram',
      ok: false,
      postId: null,
      errorAlert: 'Instagram Business Account is not linked. Click "Continue with Facebook" in Channel Connections to select a Page with a linked Instagram profile.',
    };
  }
  if (!imageUrl || !/^https?:\/\//i.test(imageUrl)) {
    return {
      channel: 'instagram',
      ok: false,
      postId: null,
      errorAlert: 'Instagram Business publishing requires a publicly accessible HTTPS image URL.',
    };
  }

  // Step 1: Create container
  const createRes = await fetchImpl(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(igUserId)}/media`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        image_url: imageUrl,
        caption: params.caption.trim(),
        access_token: token,
      }),
    }
  );
  const { json: createJson, rawText: createRaw } = await parseResponseSafe(createRes);

  if (!createRes.ok || createJson?.error || !createJson?.id) {
    return {
      channel: 'instagram',
      ok: false,
      postId: null,
      errorAlert: formatDirectApiErrorAlert({
        provider: 'Meta',
        status: createRes.status,
        payload: createJson,
        rawText: createRaw,
      }),
    };
  }

  // Step 2: Publish container
  const publishRes = await fetchImpl(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(igUserId)}/media_publish`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        creation_id: String(createJson.id),
        access_token: token,
      }),
    }
  );
  const { json: pubJson, rawText: pubRaw } = await parseResponseSafe(publishRes);

  if (!publishRes.ok || pubJson?.error) {
    return {
      channel: 'instagram',
      ok: false,
      postId: null,
      errorAlert: formatDirectApiErrorAlert({
        provider: 'Meta',
        status: publishRes.status,
        payload: pubJson,
        rawText: pubRaw,
      }),
    };
  }

  return {
    channel: 'instagram',
    ok: true,
    postId: String(pubJson?.id || createJson.id),
    errorAlert: null,
  };
}

// 2C. Google Business Profile STANDARD LocalPost
export async function publishToGmbLocalPost(
  params: {
    googleAccessToken: string;
    accountId: string;
    locationId: string;
    summary: string;
    imageUrl?: string;
    ctaType?: 'LEARN_MORE' | 'ORDER' | 'BOOK' | 'CALL' | 'SHOP' | 'SIGN_UP' | 'NONE';
    ctaUrl?: string;
  },
  fetchImpl: FetchLike = fetch
): Promise<ChannelPublishResult> {
  const token = String(params.googleAccessToken || '').trim();
  const accountId = normalizeAccountId(params.accountId);
  const locationId = normalizeLocationId(params.locationId);

  if (!token || !accountId || !locationId) {
    return {
      channel: 'google_business',
      ok: false,
      postId: null,
      errorAlert:
        'Connect Google Business Profile in Channel Connections to publish posts.',
    };
  }

  const payload: Record<string, any> = {
    languageCode: 'en',
    topicType: 'STANDARD',
    summary: params.summary.trim().slice(0, 1500),
  };

  if (params.imageUrl?.trim() && /^https?:\/\//i.test(params.imageUrl.trim())) {
    payload.media = [{ mediaFormat: 'PHOTO', sourceUrl: params.imageUrl.trim() }];
  }

  if (params.ctaType && params.ctaType !== 'NONE') {
    if (params.ctaType === 'CALL') {
      payload.callToAction = { actionType: 'CALL' };
    } else if (params.ctaUrl?.trim()) {
      payload.callToAction = { actionType: params.ctaType, url: params.ctaUrl.trim() };
    }
  }

  const res = await fetchImpl(
    `https://mybusiness.googleapis.com/v4/accounts/${encodeURIComponent(
      accountId
    )}/locations/${encodeURIComponent(locationId)}/localPosts`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    }
  );
  const { json, rawText } = await parseResponseSafe(res);

  if (!res.ok || json?.error) {
    return {
      channel: 'google_business',
      ok: false,
      postId: null,
      errorAlert: formatDirectApiErrorAlert({
        provider: 'Google Business Profile',
        status: res.status,
        payload: json,
        rawText,
      }),
    };
  }

  return {
    channel: 'google_business',
    ok: true,
    postId: String(json?.name || 'published'),
    errorAlert: null,
  };
}

// 3A. Fetch GMB Reviews (with Places API Fallback)
export async function fetchGmbReviewsDirect(
  params: {
    googleAccessToken: string;
    accountId: string;
    locationId: string;
    googlePlacesApiKey?: string;
    googlePlaceId?: string;
  },
  fetchImpl: FetchLike = fetch
): Promise<PlatformFetchOutcome> {
  const token = String(params.googleAccessToken || '').trim();
  const accountId = normalizeAccountId(params.accountId);
  const locationId = normalizeLocationId(params.locationId);
  const placesKey = String(params.googlePlacesApiKey || '').trim();
  const placeId = String(params.googlePlaceId || '').trim();

  const starMap: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

  if (token && accountId && locationId) {
    const res = await fetchImpl(
      `https://mybusiness.googleapis.com/v4/accounts/${encodeURIComponent(
        accountId
      )}/locations/${encodeURIComponent(locationId)}/reviews?pageSize=50`,
      { method: 'GET', headers: { Authorization: `Bearer ${token}` } }
    );
    const { json, rawText } = await parseResponseSafe(res);

    if (res.ok && !json?.error) {
      const reviews = Array.isArray(json?.reviews) ? json.reviews : [];
      const items: GrowthSuiteFeedbackItem[] = reviews.map((r: any, idx: number) => {
        const resourceName = String(
          r.name || `accounts/${accountId}/locations/${locationId}/reviews/${r.reviewId || idx}`
        );
        return {
          id: `gmb:${resourceName}`,
          platform: 'google_business',
          kind: 'gmb_review',
          author: String(r.reviewer?.displayName || 'Google Guest'),
          rating: starMap[String(r.starRating || '').toUpperCase()] || Number(r.starRating) || 5,
          text: String(r.comment || '(Star rating without comment)'),
          createdAt: String(r.updateTime || r.createTime || new Date().toISOString()),
          canReplyViaApi: true,
          replyTargetId: resourceName,
          existingReply: r.reviewReply?.comment ? String(r.reviewReply.comment) : null,
        };
      });
      return { platform: 'google_business', ok: true, items, errorAlert: null };
    }

    const gmbErr = formatDirectApiErrorAlert({
      provider: 'Google Business Profile',
      status: res.status,
      payload: json,
      rawText,
    });

    if (placesKey && placeId) {
      const fallback = await fetchGooglePlacesReviewsDirect({ placesKey, placeId }, fetchImpl);
      if (fallback.ok) {
        return {
          ...fallback,
          errorAlert: `${gmbErr} — Loaded read-only reviews via Google Places API fallback.`,
        };
      }
    }

    return { platform: 'google_business', ok: false, items: [], errorAlert: gmbErr };
  }

  if (placesKey && placeId) {
    return fetchGooglePlacesReviewsDirect({ placesKey, placeId }, fetchImpl);
  }

  return {
    platform: 'google_business',
    ok: false,
    items: [],
    errorAlert:
      'Google Business Profile is not connected. Click "Connect Google Business Profile" in Channel Connections.',
  };
}

async function fetchGooglePlacesReviewsDirect(
  params: { placesKey: string; placeId: string },
  fetchImpl: FetchLike
): Promise<PlatformFetchOutcome> {
  const res = await fetchImpl(
    `https://places.googleapis.com/v1/places/${encodeURIComponent(params.placeId)}`,
    {
      method: 'GET',
      headers: {
        'X-Goog-Api-Key': params.placesKey,
        'X-Goog-FieldMask': 'id,displayName,rating,reviews',
      },
    }
  );
  const { json, rawText } = await parseResponseSafe(res);
  if (!res.ok || json?.error) {
    return {
      platform: 'google_business',
      ok: false,
      items: [],
      errorAlert: formatDirectApiErrorAlert({
        provider: 'Google Places',
        status: res.status,
        payload: json,
        rawText,
      }),
    };
  }
  const reviews = Array.isArray(json?.reviews) ? json.reviews : [];
  const items: GrowthSuiteFeedbackItem[] = reviews.map((r: any, idx: number) => ({
    id: `places:${String(r.name || idx)}`,
    platform: 'google_business',
    kind: 'places_review',
    author: String(r.authorAttribution?.displayName || 'Google Guest'),
    rating: typeof r.rating === 'number' ? r.rating : 5,
    text: String(r.text?.text || r.originalText?.text || '(Star rating without comment)'),
    createdAt: String(r.publishTime || new Date().toISOString()),
    canReplyViaApi: false,
    replyTargetId: String(r.name || ''),
    replyRestrictionNote:
      'Google Places API fallback is read-only. Connect GBP OAuth with business.manage to publish replies directly.',
  }));
  return { platform: 'google_business', ok: true, items, errorAlert: null };
}

// 3B. Fetch Facebook Page Ratings & Feed Comments
export async function fetchFacebookRatingsAndCommentsDirect(
  params: { pageId: string; accessToken: string },
  fetchImpl: FetchLike = fetch
): Promise<PlatformFetchOutcome> {
  const token = String(params.accessToken || '').trim();
  const pageId = String(params.pageId || '').trim();
  if (!token || !pageId) {
    return {
      platform: 'facebook',
      ok: false,
      items: [],
      errorAlert: 'Facebook Page is not connected. Click "Continue with Facebook" in Channel Connections.',
    };
  }

  const items: GrowthSuiteFeedbackItem[] = [];
  const errors: string[] = [];

  // Ratings
  const ratingsRes = await fetchImpl(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(
      pageId
    )}/ratings?fields=created_time,rating,recommendation_type,review_text,reviewer{id,name},open_graph_story{id}&access_token=${encodeURIComponent(
      token
    )}`,
    { method: 'GET' }
  );
  const { json: ratJson, rawText: ratRaw } = await parseResponseSafe(ratingsRes);
  if (ratingsRes.ok && !ratJson?.error) {
    for (const r of Array.isArray(ratJson?.data) ? ratJson.data : []) {
      const rec = String(r.recommendation_type || '').toLowerCase();
      const rating =
        typeof r.rating === 'number'
          ? r.rating
          : rec === 'positive'
            ? 5
            : rec === 'negative'
              ? 1
              : 3;
      const storyId = String(r.open_graph_story?.id || `${r.created_time}_${r.reviewer?.id || ''}`);
      items.push({
        id: `fb_rating:${storyId}`,
        platform: 'facebook',
        kind: 'fb_rating',
        author: String(r.reviewer?.name || 'Facebook Guest'),
        rating,
        text: String(
          r.review_text ||
            (rec === 'positive'
              ? 'Recommended this Facebook Page.'
              : rec === 'negative'
                ? 'Did not recommend this Facebook Page.'
                : '(Facebook rating)')
        ),
        createdAt: String(r.created_time || new Date().toISOString()),
        canReplyViaApi: false,
        replyTargetId: storyId,
        replyRestrictionNote:
          'Meta Graph API allows direct replies on post comments; Page Recommendations require copying the reply onto Facebook.',
      });
    }
  } else {
    errors.push(
      formatDirectApiErrorAlert({
        provider: 'Meta',
        status: ratingsRes.status,
        payload: ratJson,
        rawText: ratRaw,
      })
    );
  }

  // Feed post comments
  const feedRes = await fetchImpl(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(
      pageId
    )}/feed?fields=id,message,created_time,permalink_url,comments{id,from,message,created_time}&access_token=${encodeURIComponent(
      token
    )}`,
    { method: 'GET' }
  );
  const { json: feedJson, rawText: feedRaw } = await parseResponseSafe(feedRes);
  if (feedRes.ok && !feedJson?.error) {
    for (const post of Array.isArray(feedJson?.data) ? feedJson.data : []) {
      const comments = Array.isArray(post?.comments?.data) ? post.comments.data : [];
      for (const c of comments) {
        if (!c?.message) continue;
        if (c.from?.id && String(c.from.id) === pageId) continue;
        items.push({
          id: `fb_comment:${String(c.id)}`,
          platform: 'facebook',
          kind: 'fb_comment',
          author: String(c.from?.name || 'Facebook User'),
          rating: null,
          text: String(c.message),
          createdAt: String(c.created_time || post.created_time || new Date().toISOString()),
          canReplyViaApi: true,
          replyTargetId: String(c.id),
          permalink: post.permalink_url ? String(post.permalink_url) : null,
        });
      }
    }
  } else {
    errors.push(
      formatDirectApiErrorAlert({
        provider: 'Meta',
        status: feedRes.status,
        payload: feedJson,
        rawText: feedRaw,
      })
    );
  }

  return {
    platform: 'facebook',
    ok: items.length > 0 || errors.length === 0,
    items,
    errorAlert: errors.length > 0 ? errors.join(' | ') : null,
  };
}

// 3C. Fetch Instagram Media Comments
export async function fetchInstagramCommentsDirect(
  params: { igUserId: string; accessToken: string; ownUsername?: string },
  fetchImpl: FetchLike = fetch
): Promise<PlatformFetchOutcome> {
  const token = String(params.accessToken || '').trim();
  const igUserId = String(params.igUserId || '').trim();
  if (!token || !igUserId) {
    return {
      platform: 'instagram',
      ok: false,
      items: [],
      errorAlert: 'Instagram Business Account is not linked. Reconnect with Facebook in Channel Connections and select a Page linked to Instagram.',
    };
  }

  const res = await fetchImpl(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(
      igUserId
    )}/media?fields=id,caption,permalink,timestamp,comments{id,username,text,timestamp}&access_token=${encodeURIComponent(
      token
    )}`,
    { method: 'GET' }
  );
  const { json, rawText } = await parseResponseSafe(res);

  if (!res.ok || json?.error) {
    return {
      platform: 'instagram',
      ok: false,
      items: [],
      errorAlert: formatDirectApiErrorAlert({
        provider: 'Meta',
        status: res.status,
        payload: json,
        rawText,
      }),
    };
  }

  const own = String(params.ownUsername || '').replace(/^@/, '').toLowerCase();
  const items: GrowthSuiteFeedbackItem[] = [];
  for (const media of Array.isArray(json?.data) ? json.data : []) {
    for (const c of Array.isArray(media?.comments?.data) ? media.comments.data : []) {
      if (!c?.text) continue;
      const username = String(c.username || 'Instagram Guest');
      if (own && username.toLowerCase() === own) continue;
      items.push({
        id: `ig_comment:${String(c.id)}`,
        platform: 'instagram',
        kind: 'ig_comment',
        author: username.startsWith('@') ? username : `@${username}`,
        rating: null,
        text: String(c.text),
        createdAt: String(c.timestamp || media.timestamp || new Date().toISOString()),
        canReplyViaApi: true,
        replyTargetId: String(c.id),
        permalink: media.permalink ? String(media.permalink) : null,
      });
    }
  }

  return { platform: 'instagram', ok: true, items, errorAlert: null };
}

// 3D. One-Click Direct Reply Publishing (GMB PUT / FB POST / IG POST)
export async function postDirectPlatformReply(
  params: {
    item: GrowthSuiteFeedbackItem;
    replyText: string;
    creds: GrowthSuiteCredentials;
  },
  fetchImpl: FetchLike = fetch
): Promise<{ ok: boolean; replyId: string | null; errorAlert: string | null }> {
  const replyText = String(params.replyText || '').trim();
  if (!replyText) {
    return { ok: false, replyId: null, errorAlert: 'Enter a reply before posting.' };
  }

  const { item, creds } = params;

  if (item.platform === 'google_business') {
    if (!item.canReplyViaApi) {
      return {
        ok: false,
        replyId: null,
        errorAlert:
          item.replyRestrictionNote ||
          'Google Places read-only reviews cannot be replied to directly via API.',
      };
    }
    const token = String(creds.googleAccessToken || '').trim();
    if (!token) {
      return {
        ok: false,
        replyId: null,
        errorAlert: 'Google Business Profile session is missing or expired. Reconnect in Channel Connections.',
      };
    }
    const reviewPath = item.replyTargetId.includes('reviews/')
      ? item.replyTargetId
      : `accounts/${normalizeAccountId(creds.googleAccountId)}/locations/${normalizeLocationId(
          creds.googleLocationId
        )}/reviews/${item.replyTargetId}`;

    const res = await fetchImpl(
      `https://mybusiness.googleapis.com/v4/${reviewPath}/reply`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ comment: replyText }),
      }
    );
    const { json, rawText } = await parseResponseSafe(res);
    if (!res.ok || json?.error) {
      return {
        ok: false,
        replyId: null,
        errorAlert: formatDirectApiErrorAlert({
          provider: 'Google Business Profile',
          status: res.status,
          payload: json,
          rawText,
        }),
      };
    }
    return { ok: true, replyId: reviewPath, errorAlert: null };
  }

  if (item.platform === 'facebook') {
    if (!item.canReplyViaApi) {
      return {
        ok: false,
        replyId: null,
        errorAlert:
          item.replyRestrictionNote ||
          'Facebook Page Recommendations cannot be replied to directly via Graph API.',
      };
    }
    const token = String(creds.metaAccessToken || '').trim();
    if (!token) {
      return {
        ok: false,
        replyId: null,
        errorAlert: 'Facebook session is missing or expired. Reconnect with Facebook in Channel Connections.',
      };
    }
    const res = await fetchImpl(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(item.replyTargetId)}/comments`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: replyText, access_token: token }),
      }
    );
    const { json, rawText } = await parseResponseSafe(res);
    if (!res.ok || json?.error) {
      return {
        ok: false,
        replyId: null,
        errorAlert: formatDirectApiErrorAlert({
          provider: 'Meta',
          status: res.status,
          payload: json,
          rawText,
        }),
      };
    }
    return { ok: true, replyId: String(json?.id || item.replyTargetId), errorAlert: null };
  }

  // Instagram comment reply
  const token = String(creds.metaAccessToken || '').trim();
  if (!token) {
    return {
      ok: false,
      replyId: null,
      errorAlert: 'Facebook/Instagram session is missing or expired. Reconnect with Facebook in Channel Connections.',
    };
  }
  const res = await fetchImpl(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(item.replyTargetId)}/replies`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: replyText, access_token: token }),
    }
  );
  const { json, rawText } = await parseResponseSafe(res);
  if (!res.ok || json?.error) {
    return {
      ok: false,
      replyId: null,
      errorAlert: formatDirectApiErrorAlert({
        provider: 'Meta',
        status: res.status,
        payload: json,
        rawText,
      }),
    };
  }
  return { ok: true, replyId: String(json?.id || item.replyTargetId), errorAlert: null };
}
