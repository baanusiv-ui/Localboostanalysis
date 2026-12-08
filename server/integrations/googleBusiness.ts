import type { DependencyCheck } from '../../shared/types/index.js';
import { env } from '../config/env.js';

export function checkGoogleBusinessReadiness(): DependencyCheck {
  const hasId = env.GOOGLE_BUSINESS_PROFILE_ID.trim().length > 0;
  const hasClientId = (process.env['GOOGLE_OAUTH_CLIENT_ID'] ?? '').trim().length > 0;
  const hasClientSecret = (process.env['GOOGLE_OAUTH_CLIENT_SECRET'] ?? '').trim().length > 0;

  if (!hasId || !hasClientId || !hasClientSecret) {
    return {
      status: 'not_configured',
      configured: false,
      details: `Google Business Profile (${env.GOOGLE_BUSINESS_PROFILE_ID}) OAuth credentials not yet configured.`,
    };
  }

  return {
    status: 'degraded',
    configured: true,
    details: `Google Business Profile (${env.GOOGLE_BUSINESS_PROFILE_ID}) OAuth client configured; awaiting OAuth token grant.`,
  };
}
