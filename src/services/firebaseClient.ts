/// <reference types="vite/client" />
import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword, signOut, type Auth, type User } from 'firebase/auth';

function getFirebaseConfig() {
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY as string | undefined;
  const authDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined;
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined;

  if (!apiKey || !authDomain || !projectId) {
    return null;
  }
  return { apiKey, authDomain, projectId };
}

export function getFirebaseClientApp(): FirebaseApp | null {
  const config = getFirebaseConfig();
  if (!config) return null;
  const existing = getApps();
  if (existing.length > 0 && existing[0]) return existing[0];
  return initializeApp(config);
}

export function getFirebaseClientAuth(): Auth | null {
  const app = getFirebaseClientApp();
  return app ? getAuth(app) : null;
}

export async function signInOwner(email: string, password: string): Promise<User> {
  const auth = getFirebaseClientAuth();
  if (!auth) {
    throw new Error('Firebase client authentication is not configured.');
  }
  const cred = await signInWithEmailAndPassword(auth, email, password);
  return cred.user;
}

export async function signOutOwner(): Promise<void> {
  const auth = getFirebaseClientAuth();
  if (auth) {
    await signOut(auth);
  }
}
