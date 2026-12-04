import type { DependencyCheck } from '../../shared/types/index.js';
import { env } from '../config/env.js';

export function checkMakeEu2Readiness(): DependencyCheck {
  const configured = env.MAKE_EU2_WEBHOOK_URL.trim().length > 0;
  if (!configured) {
    return {
      status: 'not_configured',
      configured: false,
      details: 'Make EU2 integration is reserved for Phase 02+ and is not configured.',
    };
  }

  return {
    status: 'degraded',
    configured: true,
    details: 'Make EU2 webhook URL present; live verification is deferred to Phase 02+.',
  };
}
