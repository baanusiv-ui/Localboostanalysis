import type { DependencyCheck } from '../../shared/types/index.js';
import { env } from '../config/env.js';

export function checkMetaReadiness(): DependencyCheck {
  const hasId = env.META_BUSINESS_ID.trim().length > 0;
  const hasToken = env.META_ACCESS_TOKEN.trim().length > 0;

  if (!hasId || !hasToken) {
    return {
      status: 'not_configured',
      configured: false,
      details: 'Meta Business access token is not configured; reporting not_configured.',
    };
  }

  return {
    status: 'degraded',
    configured: true,
    details: `Meta Business (${env.META_BUSINESS_ID}) token present; awaiting authenticated API verification.`,
  };
}
