import type { DependencyCheck } from '../../shared/types/index.js';
import { env } from '../config/env.js';

export function checkGa4Readiness(): DependencyCheck {
  const hasProperty = env.GA4_PROPERTY_ID.trim().length > 0;
  if (!hasProperty) {
    return {
      status: 'not_configured',
      configured: false,
      details: 'GA4 Property ID is not configured.',
    };
  }

  return {
    status: 'degraded',
    configured: true,
    details: `GA4 (${env.GA4_PROPERTY_ID}) configured; awaiting authenticated API verification.`,
  };
}
