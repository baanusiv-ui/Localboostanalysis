import type { DependencyCheck } from '../../shared/types/index.js';

export function checkSopAdapterReadiness(): DependencyCheck {
  const baseUrl = (process.env['SOP_API_BASE_URL'] ?? '').trim();
  const apiKey = (process.env['SOP_API_KEY'] ?? '').trim();

  if (!baseUrl || !apiKey) {
    return {
      status: 'not_configured',
      configured: false,
      details: 'Read-only SOP system adapter is not configured.',
    };
  }

  return {
    status: 'degraded',
    configured: true,
    details: 'SOP adapter credentials present; awaiting live handshake verification.',
  };
}
