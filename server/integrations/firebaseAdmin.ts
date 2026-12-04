import type { DependencyCheck } from '../../shared/types/index.js';
import { env } from '../config/env.js';

export function checkFirebaseAdminReadiness(): DependencyCheck {
  const hasProjectId = env.FIREBASE_PROJECT_ID.trim().length > 0;
  const hasClientEmail = env.FIREBASE_CLIENT_EMAIL.trim().length > 0;
  const hasPrivateKey = env.FIREBASE_PRIVATE_KEY.trim().length > 0;

  if (!hasProjectId || !hasClientEmail || !hasPrivateKey) {
    return {
      status: 'not_configured',
      configured: false,
      details: 'Firebase Admin SDK credentials are not configured.',
    };
  }

  return {
    status: 'degraded',
    configured: true,
    details: 'Credentials present; live Firebase Admin verification is deferred to Phase 02.',
  };
}
