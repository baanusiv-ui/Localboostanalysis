import type { DependencyCheck } from '../../shared/types/index.js';
import { env } from '../config/env.js';

export function checkGoogleBusinessReadiness(): DependencyCheck {
  const hasId = env.GOOGLE_BUSINESS_PROFILE_ID.trim().length > 0;
  if (!hasId) {
    return {
      status: 'not_configured',
      configured: false,
      details: 'Google Business Profile ID is not configured.',
    };
  }

  return {
    status: 'not_configured',
    configured: false,
    details: `Google Business Profile (${env.GOOGLE_BUSINESS_PROFILE_ID}) OAuth credentials not yet configured.`,
  };
}
