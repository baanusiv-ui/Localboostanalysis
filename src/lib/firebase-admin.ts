import { cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

const TARGET_PROJECT_ID =
  String(process.env.FIREBASE_PROJECT_ID || '').trim() || firebaseConfig.projectId;
const TARGET_DATABASE_ID =
  String(process.env.FIREBASE_DATABASE_ID || '').trim() ||
  firebaseConfig.firestoreDatabaseId ||
  '(default)';

export const FIRESTORE_TARGET_CONFIG = {
  projectId: TARGET_PROJECT_ID,
  databaseId: TARGET_DATABASE_ID,
} as const;

export function parseAndValidateServiceAccountJson(
  raw: string,
  expectedProjectId: string = TARGET_PROJECT_ID
): ServiceAccount | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  let parsed: ServiceAccount & { project_id?: string; private_key?: string; client_email?: string };
  try {
    const jsonText = trimmed.startsWith('{')
      ? trimmed
      : Buffer.from(trimmed, 'base64').toString('utf8');
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON or base64-encoded JSON');
  }
  const saProjectId = parsed.projectId || parsed.project_id;
  if (!saProjectId || saProjectId !== expectedProjectId) {
    throw new Error(
      `FIREBASE_SERVICE_ACCOUNT_JSON project mismatch (expected ${expectedProjectId})`
    );
  }
  if (!(parsed.clientEmail || parsed.client_email) || !(parsed.privateKey || parsed.private_key)) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is missing required service account fields');
  }
  return parsed;
}

function resolveServiceAccountCredential(): ReturnType<typeof cert> | undefined {
  const raw = String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return undefined;
  try {
    const parsed = parseAndValidateServiceAccountJson(raw, TARGET_PROJECT_ID);
    return parsed ? cert(parsed) : undefined;
  } catch (err) {
    console.error(
      '[firebase-admin] Rejected FIREBASE_SERVICE_ACCOUNT_JSON:',
      err instanceof Error ? err.message : 'invalid credential format'
    );
    return undefined;
  }
}

const explicitCredential = resolveServiceAccountCredential();

export const adminApp: App =
  getApps().find((app) => app.name === '[DEFAULT]') ||
  initializeApp(
    explicitCredential
      ? {
          credential: explicitCredential,
          projectId: TARGET_PROJECT_ID,
        }
      : {
          projectId: TARGET_PROJECT_ID,
        }
  );

export const adminAuth = getAuth(adminApp);

let cachedMasterDb: Firestore | null = null;

export function getMasterFirestore(): Firestore {
  if (cachedMasterDb) return cachedMasterDb;
  cachedMasterDb =
    TARGET_DATABASE_ID && TARGET_DATABASE_ID !== '(default)'
      ? getFirestore(adminApp, TARGET_DATABASE_ID)
      : getFirestore(adminApp);
  return cachedMasterDb;
}
