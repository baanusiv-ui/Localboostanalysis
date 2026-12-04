import type { DependencyCheck } from '../../shared/types/index.js';

export function checkPosAdapterReadiness(): DependencyCheck {
  const baseUrl = (process.env['POS_API_BASE_URL'] ?? '').trim();
  const apiKey = (process.env['POS_API_KEY'] ?? '').trim();

  if (!baseUrl || !apiKey) {
    return {
      status: 'not_configured',
      configured: false,
      details: 'Read-only POS adapter (baanusiv-ui/paanagam-ai-pos) is not configured.',
    };
  }

  return {
    status: 'degraded',
    configured: true,
    details: 'POS adapter credentials present; awaiting live handshake verification.',
  };
}
