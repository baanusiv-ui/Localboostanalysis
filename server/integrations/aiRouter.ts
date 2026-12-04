import type { DependencyCheck } from '../../shared/types/index.js';
import { env } from '../config/env.js';

export function checkAiRouterReadiness(): DependencyCheck {
  const configured = env.AIROUTER_API_KEY.trim().length > 0 && env.AIROUTER_BASE_URL.trim().length > 0;
  if (!configured) {
    return {
      status: 'not_configured',
      configured: false,
      details: 'AIRouter integration is reserved for Phase 02+ and is not configured.',
    };
  }

  return {
    status: 'degraded',
    configured: true,
    details: 'AIRouter credentials present; live verification is deferred to Phase 02+.',
  };
}
