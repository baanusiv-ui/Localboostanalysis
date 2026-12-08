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

import { createSign } from 'node:crypto';
import type { ResolvedDateRange } from '../../shared/utils/dateRange.js';

export async function fetchGa4Report(range: ResolvedDateRange) {
  const property = env.GA4_PROPERTY_ID.trim();
  if (!/^\d+$/.test(property) || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
    throw new Error('GA4_NOT_CONFIGURED');
  }
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode({
    iss: env.FIREBASE_CLIENT_EMAIL,
    scope: 'https://www.googleapis.com/auth/analytics.readonly',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now, exp: now + 3600,
  });
  const signature = createSign('RSA-SHA256').update(unsigned).sign(env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'), 'base64url');
  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', signal: AbortSignal.timeout(10000),
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + signature }),
  });
  if (!tokenResponse.ok) throw new Error('GA4_AUTH_FAILED');
  const token = await tokenResponse.json() as { access_token?: string };
  if (!token.access_token) throw new Error('GA4_AUTH_FAILED');
  const report = async (dimensions: string[], metrics: string[]) => {
    const response = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${property}:runReport`, {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { Authorization: 'Bearer ' + token.access_token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dateRanges: [{ startDate: range.fromDate, endDate: range.toDate }],
        dimensions: dimensions.map(name => ({ name })),
        metrics: metrics.map(name => ({ name })),
        dimensionFilter: { filter: { fieldName: 'hostName', stringFilter: { matchType: 'EXACT', value: '96degree.co.in' } } },
        limit: 100,
      }),
    });
    if (!response.ok) throw new Error('GA4_REPORT_FAILED');
    return await response.json() as unknown;
  };
  const [overview, acquisition, pages, events] = await Promise.all([
    report([], ['activeUsers', 'sessions', 'screenPageViews', 'engagedSessions']),
    report(['sessionDefaultChannelGroup'], ['sessions', 'activeUsers']),
    report(['pagePath'], ['screenPageViews']),
    report(['eventName'], ['eventCount']),
  ]);
  return { overview, acquisition, pages, events };
}
