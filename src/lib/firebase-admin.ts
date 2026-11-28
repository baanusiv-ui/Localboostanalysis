import { getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

export const FIRESTORE_TARGET_CONFIG = {
  projectId: firebaseConfig.projectId,
  databaseId: firebaseConfig.firestoreDatabaseId || '(default)',
} as const;

export const adminApp: App = getApps().find((app) => app.name === '[DEFAULT]')
  || initializeApp({
      projectId: firebaseConfig.projectId,
    });

export const adminAuth = getAuth(adminApp);

let cachedMasterDb: Firestore | null = null;

export function getMasterFirestore(): Firestore {
  if (cachedMasterDb) return cachedMasterDb;
  const dbId = firebaseConfig.firestoreDatabaseId;
  cachedMasterDb =
    dbId && dbId !== '(default)'
      ? getFirestore(adminApp, dbId)
      : getFirestore(adminApp);
  return cachedMasterDb;
}
