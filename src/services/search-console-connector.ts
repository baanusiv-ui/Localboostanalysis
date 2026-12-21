import { getDoc } from '../db/firestore-rest.ts';
import { decryptCredential } from '../lib/crypto.ts';

export type SearchConsoleEvidence = {
  connected: boolean;
  status: 'healthy' | 'disconnected' | 'insufficient_data' | 'warning';
  impressions: number | null;
  clicks: number | null;
  ctrPct: number | null;
  avgPosition: number | null;
  note: string;
  fetchedAt: string | null;
  startDate: string;
  endDate: string;
};

const READ_SCOPES = new Set([
  'https://www.googleapis.com/auth/webmasters.readonly',
  'https://www.googleapis.com/auth/webmasters',
]);

export function validSearchConsoleProperty(property: string): boolean {
  if (property.length > 300) return false;
  if (/^sc-domain:(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(property)) return true;
  try {
    const parsed = new URL(property);
    return ['https:', 'http:'].includes(parsed.protocol) && !!parsed.hostname && !parsed.username && !parsed.password && !parsed.hash && !parsed.search && property.endsWith('/');
  } catch { return false; }
}

export function hasSearchConsoleScope(scope: unknown): boolean {
  const scopes = typeof scope === 'string' ? scope.split(/\s+/) : Array.isArray(scope) ? scope : [];
  return scopes.some(s => typeof s === 'string' && READ_SCOPES.has(s));
}

export function unavailableSearchConsole(startDate: string, endDate: string, note = 'PBOS Search Console authorization not verified.'): SearchConsoleEvidence {
  return { connected: false, status: 'disconnected', impressions: null, clicks: null, ctrPct: null, avgPosition: null, note, fetchedAt: null, startDate, endDate };
}

export async function querySearchConsole(params: {
  property: string; accessToken: string | null; scope: unknown; startDate: string; endDate: string; fetchImpl?: typeof fetch;
}): Promise<SearchConsoleEvidence> {
  const { property, accessToken, scope, startDate, endDate } = params;
  const missing = (note: string) => unavailableSearchConsole(startDate, endDate, note);
  if (!validSearchConsoleProperty(property)) return missing('Set the exact Search Console domain or URL-prefix property in PBOS settings.');
  if (!accessToken || !hasSearchConsoleScope(scope)) return missing('Authorize PBOS Google OAuth with Search Console read access. ChatGPT/Windsor access is separate.');
  const validDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
  if (!validDate(startDate) || !validDate(endDate) || startDate > endDate || Date.parse(endDate) - Date.parse(startDate) > 366 * 86400000) return missing('Select a valid search reporting period of at most 367 days.');
  try {
    const response = await (params.fetchImpl || fetch)(
      'https://www.googleapis.com/webmasters/v3/sites/' + encodeURIComponent(property) + '/searchAnalytics/query',
      { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ startDate, endDate, type: 'web', dataState: 'final', dimensions: [], rowLimit: 1 }) }
    );
    if (!response.ok) return { ...missing(response.status === 401 || response.status === 403 ? 'Google denied PBOS access; reauthorize the property and read scope.' : 'Search Console request failed (HTTP ' + response.status + ').'), status: 'warning' };
    const data: unknown = await response.json();
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid report');
    const rows = (data as { rows?: unknown }).rows;
    if (rows !== undefined && !Array.isArray(rows)) throw new Error('Invalid rows');
    const first = rows?.[0];
    const base = { ...missing(''), connected: true, fetchedAt: new Date().toISOString() };
    if (!first) return { ...base, status: 'insufficient_data', note: 'Google returned no finalized rows for the selected period; recent days may be delayed.' };
    const valid = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
    if (!valid(first.clicks) || !valid(first.impressions) || !valid(first.ctr) || first.ctr > 1 || !valid(first.position)) throw new Error('Invalid metric');
    return { ...base, status: 'healthy', impressions: first.impressions, clicks: first.clicks, ctrPct: Math.round(first.ctr * 10000) / 100, avgPosition: first.position, note: 'Observed Google Search Console web totals; finalized data can lag. Not a dedicated AI Overviews report.' };
  } catch {
    return { ...missing('Search Console response unavailable or invalid. No metrics inferred.'), status: 'warning' };
  }
}

/** Call only after restaurant/outlet permissions have been verified by the route. No shared environment token or browser credentials. */
export async function readTenantSearchConsole(params: { restaurantId: number; idToken: string; property: string; startDate: string; endDate: string }): Promise<SearchConsoleEvidence> {
  for (const provider of ['search_console', 'google_business', 'google']) {
    try {
      const doc = await getDoc<Record<string, any>>('restaurants/' + params.restaurantId + '/credentials/' + provider, params.idToken);
      if (!doc?.encryptedPayload || !doc?.iv || !doc?.authTag) continue;
      const grant = decryptCredential<Record<string, any>>(String(doc.encryptedPayload), String(doc.iv), String(doc.authTag));
      if (typeof grant.accessToken !== 'string' || !hasSearchConsoleScope(grant.scope)) continue;
      return await querySearchConsole({ ...params, accessToken: grant.accessToken, scope: grant.scope });
    } catch { /* credential absent or inaccessible; fail closed */ }
  }
  return unavailableSearchConsole(params.startDate, params.endDate, 'Authorize PBOS Search Console read scope on the selected Google property. Windsor authorization does not provision PBOS credentials.');
}
