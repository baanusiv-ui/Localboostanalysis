import type { DependencyCheck } from '../../shared/types/index.js';

export function checkWebsiteAdapterReadiness(): DependencyCheck {
  const baseUrl = (process.env['WEBSITE_API_BASE_URL'] ?? 'https://96degree.co.in').trim();
  const apiKey = (process.env['WEBSITE_API_KEY'] ?? '').trim();

  if (!apiKey) {
    return {
      status: 'not_configured',
      configured: false,
      details: `Read-only website adapter (${baseUrl}) API key is not configured.`,
    };
  }

  return {
    status: 'degraded',
    configured: true,
    details: `Website adapter (${baseUrl}) key present; awaiting live handshake verification.`,
  };
}
