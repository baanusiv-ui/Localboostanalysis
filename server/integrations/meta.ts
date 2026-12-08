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

import { createHmac } from 'node:crypto';
import type { ResolvedDateRange } from '../../shared/utils/dateRange.js';

type Metric = { name?: string; values?: Array<{ end_time?: string; value?: unknown }> };
type GraphResult = {
  id?: string; name?: string; username?: string; followers_count?: number;
  media_count?: number; access_token?: string; data?: Metric[]; error?: unknown;
};
type SocialResult = {
  status: DependencyCheck;
  profile: { id: string; name: string | null; username: string | null; followers: number | null; mediaCount: number | null } | null;
  series: Array<{ metric: string; points: Array<{ endTime: string; value: number }> }>;
};

async function graphRead(node: string, params: Record<string, string>, token: string): Promise<GraphResult> {
  if (!/^\d+(?:\/insights)?$/.test(node)) throw new Error('Invalid Meta asset ID');
  const url = new URL('https://graph.facebook.com/' + env.META_GRAPH_API_VERSION + '/' + node);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  if (env.META_APP_SECRET) {
    url.searchParams.set('appsecret_proof', createHmac('sha256', env.META_APP_SECRET).update(token).digest('hex'));
  }
  const response = await fetch(url, {
    headers: { Authorization: 'Bearer ' + token },
    signal: AbortSignal.timeout(8000),
    redirect: 'error',
  });
  if (!response.ok) throw new Error('Meta request rejected');
  const result = await response.json() as GraphResult;
  if (!result || typeof result !== 'object' || result.error) throw new Error('Meta response invalid');
  return result;
}

function numeric(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

async function readSocial(platform: 'facebook' | 'instagram', range: ResolvedDateRange): Promise<SocialResult> {
  const id = platform === 'facebook' ? env.META_FACEBOOK_PAGE_ID.trim() : env.META_INSTAGRAM_USER_ID.trim();
  const baseToken = env.META_ACCESS_TOKEN.trim();
  const configured = Boolean(id && baseToken);
  if (!configured) return { status: { status: 'not_configured', configured: false, details: 'Meta asset ID or token missing.' }, profile: null, series: [] };
  let profile: SocialResult['profile'] = null;
  try {
    let token = baseToken;
    const fields = platform === 'facebook' ? 'id,name,followers_count' : 'id,name,username,followers_count,media_count';
    if (platform === 'facebook') {
      // Page insights may require a Page access token. Never return it to the client.
      try {
        const page = await graphRead(id, { fields: 'id,access_token' }, baseToken);
        if (page.id === id && typeof page.access_token === 'string' && page.access_token) token = page.access_token;
      } catch { /* Try the configured credential if Page token discovery is unavailable. */ }
    }
    const info = await graphRead(id, { fields }, token);
    if (info.id !== id) throw new Error('Meta asset mismatch');
    profile = { id, name: typeof info.name === 'string' ? info.name : null, username: typeof info.username === 'string' ? info.username : null, followers: numeric(info.followers_count), mediaCount: numeric(info.media_count) };
    const since = Math.floor(Date.parse(range.fromDate + 'T00:00:00+05:30') / 1000);
    const until = Math.min(Math.floor(Date.parse(range.toDate + 'T00:00:00+05:30') / 1000) + 86400, Math.floor(Date.now() / 1000));
    if (!Number.isFinite(since) || !Number.isFinite(until) || until <= since || until - since > 90 * 86400) {
      return { status: { status: 'degraded', configured: true, details: 'Profile verified; insights require a valid range of at most 90 days.' }, profile, series: [] };
    }
    const metrics = platform === 'facebook' ? ['page_follows', 'page_media_view', 'page_post_engagements'] : ['reach'];
    const results = await Promise.allSettled(metrics.map(metric => graphRead(id + '/insights', { metric, period: 'day', since: String(since), until: String(until) }, token)));
    const series: SocialResult['series'] = [];
    let failures = 0;
    results.forEach((result, index) => {
      if (result.status !== 'fulfilled' || !Array.isArray(result.value.data)) { failures++; return; }
      const metric = metrics[index];
      for (const item of result.value.data) {
        if (item.name !== metric || !metric || !Array.isArray(item.values)) continue;
        const points = item.values.flatMap(point => {
          const value = numeric(point.value);
          return typeof point.end_time === 'string' && value !== null ? [{ endTime: point.end_time, value }] : [];
        });
        series.push({ metric, points });
      }
    });
    return { status: { status: failures ? 'degraded' : 'connected', configured: true, details: failures ? 'Profile verified; some insights unavailable.' : 'Authenticated Meta profile and insights requests succeeded. Empty metrics indicate unavailable data.' }, profile, series };
  } catch {
    return { status: { status: 'degraded', configured: true, details: 'Meta API verification failed; review token permissions and asset assignment.' }, profile, series: [] };
  }
}

const socialCache = new Map<string, { expires: number; value: { facebook: SocialResult; instagram: SocialResult } }>();
const inFlight = new Map<string, Promise<{ facebook: SocialResult; instagram: SocialResult }>>();

export async function fetchMetaSocial(range: ResolvedDateRange) {
  const key = range.fromDate + ':' + range.toDate;
  const cached = socialCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.value;
  const pending = inFlight.get(key);
  if (pending) return pending;
  if (inFlight.size >= 8) {
    const unavailable: SocialResult = { status: { status: 'degraded', configured: true, details: 'Analytics temporarily busy; retry later.' }, profile: null, series: [] };
    return { facebook: unavailable, instagram: unavailable };
  }
  const task = Promise.all([readSocial('facebook', range), readSocial('instagram', range)]).then(([facebook, instagram]) => {
    const value = { facebook, instagram };
    if (socialCache.size >= 32) {
      const oldest = socialCache.keys().next().value;
      if (oldest !== undefined) socialCache.delete(oldest);
    }
    socialCache.set(key, { expires: Date.now() + 300000, value });
    return value;
  }).finally(() => inFlight.delete(key));
  inFlight.set(key, task);
  return task;
}
