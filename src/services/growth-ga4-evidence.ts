import { getDoc, queryCollection } from '../db/firestore-rest.ts';
import { decryptCredential } from '../lib/crypto.ts';

export type GrowthGa4Evidence = {
  connected: boolean;
  propertyId: string | null;
  startDate: string;
  endDate: string;
  fetchedAt: string | null;
  sessions: number | null;
  users: number | null;
  organicSessions: number | null;
  note: string;
};

export function unavailableGrowthGa4(startDate: string, endDate: string, note = 'PBOS Analytics read access not verified.', propertyId: string | null = null): GrowthGa4Evidence {
  return { connected: false, propertyId, startDate, endDate, fetchedAt: null, sessions: null, users: null, organicSessions: null, note };
}

const readScope = 'https://www.googleapis.com/auth/analytics.readonly';
const hasReadScope = (scope: unknown) => typeof scope === 'string' && scope.split(/\s+/).some(s => s === readScope || s === 'https://www.googleapis.com/auth/analytics');
const validProperty = (p: string) => /^[0-9]{4,20}$/.test(p);
const dateOk = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10) === d;

export async function queryGrowthGa4(params: { propertyId: string; accessToken: string; startDate: string; endDate: string; fetchImpl?: typeof fetch }): Promise<GrowthGa4Evidence> {
  const { propertyId, accessToken, startDate, endDate } = params;
  const empty = unavailableGrowthGa4(startDate, endDate, undefined, validProperty(propertyId) ? propertyId : null);
  if (!validProperty(propertyId) || !accessToken || !dateOk(startDate) || !dateOk(endDate) || startDate > endDate || Date.parse(endDate) - Date.parse(startDate) > 366 * 86400000) return empty;
  const report = async (organic: boolean) => {
    const response = await (params.fetchImpl || fetch)(
      'https://analyticsdata.googleapis.com/v1beta/properties/' + propertyId + ':runReport',
      { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dateRanges: [{ startDate, endDate }],
          metrics: organic ? [{ name: 'sessions' }] : [{ name: 'sessions' }, { name: 'totalUsers' }],
          ...(organic ? { dimensionFilter: { filter: { fieldName: 'sessionDefaultChannelGroup', stringFilter: { matchType: 'EXACT', value: 'Organic Search' } } } } : {}),
        }) }
    );
    if (!response.ok) throw new Error('GA4 HTTP ' + response.status);
    const data = await response.json();
    const row = Array.isArray(data?.rows) ? data.rows[0] : null;
    const metric = (index: number): number | null => {
      const value = row?.metricValues?.[index]?.value;
      if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
      const n = Number(value);
      return Number.isSafeInteger(n) ? n : null;
    };
    return { first: metric(0), second: metric(1) };
  };
  try {
    const totals = await report(false);
    let organicSessions: number | null = null;
    try { organicSessions = (await report(true)).first; } catch { /* partial evidence */ }
    return { ...empty, connected: true, fetchedAt: new Date().toISOString(), sessions: totals.first, users: totals.second, organicSessions,
      note: 'Observed GA4 website sessions and users; missing rows remain unavailable. Not search rankings or confirmed purchases.' };
  } catch {
    return { ...empty, note: 'Google Analytics report unavailable. Verify PBOS read permission and property access.' };
  }
}

/** Called only from the verified restaurant and outlet growth route. No environment or shared credential fallback. */
export async function readTenantGrowthGa4(params: { restaurantId: number; ownerUid: string; idToken: string; startDate: string; endDate: string }): Promise<GrowthGa4Evidence> {
  const { restaurantId, ownerUid, idToken, startDate, endDate } = params;
  const empty = unavailableGrowthGa4(startDate, endDate);
  try {
    const rows = await queryCollection<Record<string, any>>('restaurants/' + restaurantId, 'integrations', [
      { field: 'ownerUid', op: 'EQUAL', value: ownerUid },
      { field: 'provider', op: 'EQUAL', value: 'ga4' },
    ], idToken);
    const row = rows.find(r => r.ownerUid === ownerUid && Number(r.restaurantId) === restaurantId && r.provider === 'ga4');
    const propertyId = String(row?.metadata?.propertyId || '').replace(/^properties\//, '').trim();
    if (!validProperty(propertyId)) return { ...empty, note: 'Save the GA4 numeric property ID in the existing PBOS Analytics configuration.' };
    for (const provider of ['ga4', 'google_business', 'google']) {
      try {
        const doc = await getDoc<Record<string, any>>('restaurants/' + restaurantId + '/credentials/' + provider, idToken);
        if (!doc?.encryptedPayload || !doc?.iv || !doc?.authTag || doc.ownerUid !== ownerUid || Number(doc.restaurantId) !== restaurantId || doc.provider !== provider) continue;
        const grant = decryptCredential<Record<string, any>>(String(doc.encryptedPayload), String(doc.iv), String(doc.authTag));
        if (typeof grant.accessToken !== 'string') continue;
        if (provider === 'ga4') {
          if (String(grant.propertyId || '').replace(/^properties\//, '') !== propertyId || !hasReadScope(doc.tokenScope)) continue;
        } else if (!hasReadScope(grant.scope)) continue;
        return await queryGrowthGa4({ propertyId, accessToken: grant.accessToken, startDate, endDate });
      } catch { /* inaccessible credential remains unavailable */ }
    }
    return unavailableGrowthGa4(startDate, endDate, 'Authorize Analytics read access in PBOS Google Services; no shared token is used.', propertyId);
  } catch { return empty; }
}
