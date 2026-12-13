import { initializeApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, initializeFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/business.manage',
];

const viteEnv =
  (typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string | undefined> }).env) ||
  (typeof process !== 'undefined' && process.env.NODE_ENV === 'test' ? { VITE_FIREBASE_API_KEY: process.env.VITE_FIREBASE_API_KEY || 'pbos-emulator-only-config' } : {});

export interface ResolvedFirebaseClientConfig {
  sdkConfig: {
    apiKey: string;
    authDomain: string;
    projectId: string;
    storageBucket: string;
    messagingSenderId: string;
    appId: string;
  };
  firestoreDatabaseId: string;
}

export function resolveFirebaseClientConfig(
  env: Record<string, string | undefined> = viteEnv
): ResolvedFirebaseClientConfig {
  const pick = (envKey: string, fallback: string | undefined): string => {
    const override = String(env[envKey] || '').trim();
    return override || String(fallback || '').trim();
  };

  // Pass ONLY required public Firebase Web SDK fields (omit unused oAuthClientId, recaptchaSiteKey, measurementId)
  return {
    sdkConfig: {
      apiKey: pick('VITE_FIREBASE_API_KEY', env.MODE === 'test' ? 'pbos-emulator-only-config' : firebaseConfig.apiKey),
      authDomain: pick('VITE_FIREBASE_AUTH_DOMAIN', firebaseConfig.authDomain),
      projectId: pick('VITE_FIREBASE_PROJECT_ID', firebaseConfig.projectId),
      storageBucket: pick('VITE_FIREBASE_STORAGE_BUCKET', firebaseConfig.storageBucket),
      messagingSenderId: pick('VITE_FIREBASE_MESSAGING_SENDER_ID', firebaseConfig.messagingSenderId),
      appId: pick('VITE_FIREBASE_APP_ID', firebaseConfig.appId),
    },
    firestoreDatabaseId: pick('VITE_FIREBASE_DATABASE_ID', firebaseConfig.firestoreDatabaseId) || '(default)',
  };
}

const resolvedFirebaseConfig = resolveFirebaseClientConfig();
const app = initializeApp(resolvedFirebaseConfig.sdkConfig);
export const auth = getAuth(app);
function createFirestoreInstance() {
  try {
    return initializeFirestore(
      app,
      { experimentalForceLongPolling: true },
      resolvedFirebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, resolvedFirebaseConfig.firestoreDatabaseId);
  }
}
export const firestoreDb = createFirestoreInstance();
export const googleAuthProvider = new GoogleAuthProvider();
const googleAuthParams: Record<string, string> = {
  prompt: 'select_account',
};
const configuredLoginHint = String(viteEnv.VITE_FIREBASE_LOGIN_HINT || '').trim();
if (configuredLoginHint) {
  googleAuthParams.login_hint = configuredLoginHint;
}
googleAuthProvider.setCustomParameters(googleAuthParams);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(firestoreDb, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
if (typeof window !== 'undefined') {
  void testConnection();
}

// Ephemeral handoff-only references cleared immediately on sign-out or after use
let ephemeralGoogleAccessToken: string | null = null;
let ephemeralGoogleDriveAccessToken: string | null = null;
let ephemeralGoogleDriveEmail: string | null = null;

onAuthStateChanged(auth, (user) => {
  if (!user) {
    ephemeralGoogleAccessToken = null;
    ephemeralGoogleDriveAccessToken = null;
    ephemeralGoogleDriveEmail = null;
  }
});

export function getGoogleBusinessAccessToken(): string | null {
  return ephemeralGoogleAccessToken;
}

export function clearGoogleBusinessAccessToken(): void {
  ephemeralGoogleAccessToken = null;
}

export function getGoogleDriveAccessToken(): string | null {
  return ephemeralGoogleDriveAccessToken;
}

export function getGoogleDriveConnectedEmail(): string | null {
  return ephemeralGoogleDriveEmail;
}

export function clearGoogleDriveAccessToken(): void {
  ephemeralGoogleDriveAccessToken = null;
  ephemeralGoogleDriveEmail = null;
}

export function parseGoogleOAuthError(err: any): {
  code: string;
  message: string;
  isPopupError: boolean;
} {
  const code = String(err?.code || err?.type || err?.error || 'OAUTH_ERROR');
  const rawMessage = String(err?.message || '');

  if (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    code === 'popup_closed' ||
    rawMessage.includes('auth/popup-closed-by-user')
  ) {
    return {
      code: code || 'auth/popup-closed-by-user',
      isPopupError: true,
      message:
        'Google authorization window closed before permission was granted. Complete the consent screen (tap Continue / Advanced if prompted for unverified app testing), keep popups allowed, or try Direct Google OAuth2.',
    };
  }

  if (
    code === 'auth/popup-blocked' ||
    code === 'popup_failed_to_open' ||
    rawMessage.includes('auth/popup-blocked')
  ) {
    return {
      code: code || 'auth/popup-blocked',
      isPopupError: true,
      message:
        'Your browser blocked the Google authorization popup. Allow popups for this site or open the app directly in Chrome (not an in-app browser tab) and retry.',
    };
  }

  if (code === 'auth/user-mismatch' || rawMessage.includes('auth/user-mismatch')) {
    return {
      code: 'auth/user-mismatch',
      isPopupError: true,
      message:
        'You selected a different Google account than your signed-in Paanagam Intelligence user. Use Direct Google OAuth2 below to authorize a different Google Business account.',
    };
  }

  if (code === 'access_denied' || rawMessage.includes('access_denied')) {
    return {
      code: 'access_denied',
      isPopupError: false,
      message:
        'Google OAuth2 consent was denied (access_denied). Grant the https://www.googleapis.com/auth/business.manage scope to connect Google Business Profile.',
    };
  }

  if (
    code === 'origin_mismatch' ||
    code === 'redirect_uri_mismatch' ||
    code === 'invalid_client' ||
    rawMessage.includes('origin_mismatch') ||
    rawMessage.includes('redirect_uri_mismatch') ||
    rawMessage.includes('invalid_client')
  ) {
    const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    return {
      code,
      isPopupError: false,
      message: `OAuth Client configuration error (${code}). Verify GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the backend and confirm "${currentOrigin}/api/auth/google/callback" is registered under Authorized redirect URIs in Google Cloud Console.`,
    };
  }

  if (
    code === 'auth/permission-denied-on-the-service' ||
    code.includes('requests-from-referer') ||
    rawMessage.includes('auth/permission-denied-on-the-service') ||
    rawMessage.toLowerCase().includes('permission denied on the service') ||
    rawMessage.toLowerCase().includes('requests-from-referer')
  ) {
    const currentOrigin = typeof window !== 'undefined' ? window.location.origin : 'this origin';
    return {
      code:
        code === 'OAUTH_ERROR' ? 'auth/permission-denied-on-the-service' : code,
      isPopupError: false,
      message: `Firebase sign-in was rejected by API key restrictions for ${currentOrigin}. Allow "${currentOrigin}/*" under the Firebase Web API key Website Referrer restrictions (with Identity Toolkit API and Token Service API enabled) and ensure your browser is not stripping Referer headers.`,
    };
  }

  if (
    code === 'auth/unauthorized-domain' ||
    rawMessage.includes('auth/unauthorized-domain')
  ) {
    const currentHost = typeof window !== 'undefined' ? window.location.host : 'this domain';
    return {
      code: 'auth/unauthorized-domain',
      isPopupError: false,
      message: `Firebase Authentication blocked sign-in from "${currentHost}". Add "${currentHost}" under Firebase Console → Authentication → Settings → Authorized domains.`,
    };
  }

  return {
    code,
    isPopupError: false,
    message: rawMessage || 'Google OAuth2 authorization failed.',
  };
}

export const DEFAULT_GMB_ACCOUNT_EMAIL = 'psivakumar1974@gmail.com';

const LEGACY_GOOGLE_OAUTH_STORAGE_KEYS = [
  'localboost_custom_gbp_oauth_client_id',
  'gbp_oauth_client_id',
  'google_oauth_client_id',
];

export function clearLegacyGoogleOAuthClientCache(): void {
  if (typeof window === 'undefined') return;
  for (const key of LEGACY_GOOGLE_OAUTH_STORAGE_KEYS) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore storage access errors
    }
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      // Ignore storage access errors
    }
  }
}

export async function connectGoogleBusinessOAuth(loginHintEmail?: string): Promise<{
  accessToken: string;
  email: string | null;
}> {
  const provider = new GoogleAuthProvider();
  provider.addScope('https://www.googleapis.com/auth/business.manage');

  const resolvedHint = (
    loginHintEmail ||
    auth.currentUser?.email ||
    DEFAULT_GMB_ACCOUNT_EMAIL
  ).trim();

  const customParams: Record<string, string> = {
    prompt: 'consent',
    include_granted_scopes: 'true',
  };
  if (resolvedHint) {
    customParams.login_hint = resolvedHint;
  }
  provider.setCustomParameters(customParams);

  const result = auth.currentUser
    ? await reauthenticateWithPopup(auth.currentUser, provider)
    : await signInWithPopup(auth, provider);

  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Google OAuth2 authorization did not return an access token.');
  }
  ephemeralGoogleAccessToken = credential.accessToken;
  return {
    accessToken: credential.accessToken,
    email: result.user.email,
  };
}

export const GOOGLE_DRIVE_BACKUP_SCOPE = 'https://www.googleapis.com/auth/drive.file';

export async function connectGoogleDriveOAuth(loginHintEmail?: string): Promise<{
  accessToken: string;
  email: string | null;
}> {
  const provider = new GoogleAuthProvider();
  provider.addScope(GOOGLE_DRIVE_BACKUP_SCOPE);

  const resolvedHint = (
    loginHintEmail ||
    auth.currentUser?.email ||
    DEFAULT_GMB_ACCOUNT_EMAIL
  ).trim();

  const customParams: Record<string, string> = {
    prompt: 'consent',
    include_granted_scopes: 'true',
  };
  if (resolvedHint) {
    customParams.login_hint = resolvedHint;
  }
  provider.setCustomParameters(customParams);

  const result = auth.currentUser
    ? await reauthenticateWithPopup(auth.currentUser, provider)
    : await signInWithPopup(auth, provider);

  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Google Drive authorization did not return an access token.');
  }
  ephemeralGoogleDriveAccessToken = credential.accessToken;
  ephemeralGoogleDriveEmail = result.user.email;
  return {
    accessToken: credential.accessToken,
    email: result.user.email,
  };
}

export interface GoogleOAuthUrlCallback {
  accessToken: string | null;
  error: string | null;
  errorDescription: string | null;
  scope: string | null;
}

export function parseGoogleOAuthCallbackFromUrl(): GoogleOAuthUrlCallback | null {
  if (typeof window === 'undefined') return null;

  const hashRaw = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  const hashParams = new URLSearchParams(hashRaw);
  const queryParams = new URLSearchParams(window.location.search);

  const accessToken = hashParams.get('access_token') || queryParams.get('access_token');
  const error = hashParams.get('error') || queryParams.get('error');
  const errorDescription =
    hashParams.get('error_description') || queryParams.get('error_description');
  const scope = hashParams.get('scope') || queryParams.get('scope');

  if (!accessToken && !error) {
    return null;
  }

  // Scrub sensitive OAuth parameters from the address bar immediately
  try {
    const cleanParams = new URLSearchParams(window.location.search);
    for (const key of ['access_token', 'token_type', 'expires_in', 'scope', 'state', 'error', 'error_description', 'authuser', 'prompt']) {
      cleanParams.delete(key);
    }
    const cleanSearch = cleanParams.toString();
    const cleanUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}`;
    window.history.replaceState(null, '', cleanUrl);
  } catch {
    // Ignore history API restrictions in sandboxed environments
  }

  if (accessToken) {
    ephemeralGoogleAccessToken = accessToken;
  }

  return {
    accessToken,
    error,
    errorDescription,
    scope,
  };
}

export async function consumeGoogleBusinessRedirectCallback(): Promise<{
  accessToken: string;
  email: string | null;
} | null> {
  const result = await getRedirectResult(auth);
  if (!result) return null;

  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    return null;
  }

  ephemeralGoogleAccessToken = credential.accessToken;
  return {
    accessToken: credential.accessToken,
    email: result.user?.email || null,
  };
}

