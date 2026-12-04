import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth, type DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import type { DependencyCheck } from '../../shared/types/index.js';
import { env } from '../config/env.js';

let cachedApp: App | null = null;

function isEmulatorConfigured(): boolean {
  return (
    env.FIREBASE_AUTH_EMULATOR_HOST.trim().length > 0 ||
    env.FIRESTORE_EMULATOR_HOST.trim().length > 0 ||
    Boolean(process.env['FIREBASE_AUTH_EMULATOR_HOST']) ||
    Boolean(process.env['FIRESTORE_EMULATOR_HOST'])
  );
}

function hasServiceAccountCredentials(): boolean {
  return (
    env.FIREBASE_PROJECT_ID.trim().length > 0 &&
    env.FIREBASE_CLIENT_EMAIL.trim().length > 0 &&
    env.FIREBASE_PRIVATE_KEY.trim().length > 0
  );
}

export function getFirebaseAdminApp(): App | null {
  if (cachedApp) {
    return cachedApp;
  }

  const existing = getApps();
  if (existing.length > 0 && existing[0]) {
    cachedApp = existing[0];
    return cachedApp;
  }

  if (hasServiceAccountCredentials()) {
    cachedApp = initializeApp({
      credential: cert({
        projectId: env.FIREBASE_PROJECT_ID,
        clientEmail: env.FIREBASE_CLIENT_EMAIL,
        privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      }),
      projectId: env.FIREBASE_PROJECT_ID,
    });
    return cachedApp;
  }

  if (isEmulatorConfigured()) {
    const projectId = env.FIREBASE_PROJECT_ID.trim() || 'paanagam-intelligence-local';
    cachedApp = initializeApp({ projectId });
    return cachedApp;
  }

  return null;
}

export function getFirebaseAuth(): Auth | null {
  const app = getFirebaseAdminApp();
  return app ? getAuth(app) : null;
}

export function getFirestoreDb(): Firestore | null {
  const app = getFirebaseAdminApp();
  return app ? getFirestore(app) : null;
}

export async function verifyFirebaseIdToken(idToken: string): Promise<DecodedIdToken> {
  const auth = getFirebaseAuth();
  if (!auth) {
    throw new Error('FIREBASE_ADMIN_UNCONFIGURED');
  }
  return auth.verifyIdToken(idToken, true);
}

export function checkFirebaseAdminReadiness(): DependencyCheck {
  if (isEmulatorConfigured()) {
    getFirebaseAdminApp();
    return {
      status: 'connected',
      configured: true,
      details: 'Firebase Admin SDK connected to local emulator.',
    };
  }

  if (!hasServiceAccountCredentials()) {
    return {
      status: 'not_configured',
      configured: false,
      details: 'Firebase Admin SDK credentials are not configured.',
    };
  }

  getFirebaseAdminApp();
  return {
    status: 'connected',
    configured: true,
    details: 'Firebase Admin SDK initialized with service-account credentials.',
  };
}
