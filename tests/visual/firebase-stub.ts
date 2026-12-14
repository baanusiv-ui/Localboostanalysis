/** UI-preview stub for src/lib/firebase. No network, no credentials. Used only by tests/visual/vite.config.ts. */
export const DEFAULT_GMB_ACCOUNT_EMAIL = 'owner@preview.invalid';
export const auth: any = { currentUser: { uid: 'preview-owner', email: DEFAULT_GMB_ACCOUNT_EMAIL, getIdToken: async () => 'preview-token' } };
export const googleAuthProvider: any = {};
export const firestoreDb: any = {};
export const SCOPES: string[] = [];
export const GOOGLE_DRIVE_BACKUP_SCOPE = '';
export enum OperationType { GET = 'get' }
export const clearGoogleBusinessAccessToken = () => {};
export const clearGoogleDriveAccessToken = () => {};
export const clearLegacyGoogleOAuthClientCache = () => {};
export const consumeGoogleBusinessRedirectCallback = async () => null;
export const parseGoogleOAuthCallbackFromUrl = () => null;
export const parseGoogleOAuthError = (e: any) => ({ message: String(e?.message || e) });
export const getGoogleBusinessAccessToken = () => null;
export const getGoogleDriveAccessToken = () => null;
export const getGoogleDriveConnectedEmail = () => null;
export const connectGoogleBusinessOAuth = async () => { throw new Error('Disabled in UI preview'); };
export const connectGoogleDriveOAuth = async () => { throw new Error('Disabled in UI preview'); };
export const handleFirestoreError = () => {};
export const resolveFirebaseClientConfig = () => ({});
