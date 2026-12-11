/**
 * Account-level organic insights adapted from Paanagam-Intelligence.
 * Read-only: callers supply tenant-authorized Meta credentials. No Ads or WhatsApp fallback.
 */
import { createHmac } from 'node:crypto';

type Platform = 'facebook' | 'instagram';
type MetricName = 'page_follows' | 'page_media_view' | 'page_post_engagements' | 'reach';
type Diagnostic = { httpStatus: number | null; code: number | null; subcode: number | null; reason: 'provider_error' | 'invalid_response' | 'network_error' | 'asset_mismatch' };
type Asset = { id?: string | null; token?: string | null };
type GraphPayload = { id?: string; name?: string; username?: string; followers_count?: unknown; media_count?: unknown; access_token?: string; error?: { code?: unknown; error_subcode?: unknown }; data?: Array<{name?: string; values?: Array<{end_time?: string; value?: unknown}>}> };
type Insights = {
  status: 'connected' | 'degraded' | 'not_configured';
  profile: { id: string; name: string | null; username: string | null; followers: number | null; mediaCount: number | null } | null;
  series: Array<{ metric: MetricName; points: Array<{ endTime: string; value: number }> }>;
  diagnostics: Array<{ step: string; error: Diagnostic }>;
  verifiedAt: string | null;
};
class GraphFailure extends Error {
  constructor(readonly diagnostic: Diagnostic) { super(diagnostic.reason); }
}
const diagnostic = (reason: Diagnostic['reason'], httpStatus: number | null = null, code: number | null = null, subcode: number | null = null): Diagnostic => ({ reason, httpStatus, code, subcode });
const numberOrNull = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
const textOrNull = (value: unknown): string | null => typeof value === 'string' ? value : null;
const failure = (err: unknown) => err instanceof GraphFailure ? err.diagnostic : diagnostic('network_error');

export function resolveOrganicInsightsRange(from: unknown, to: unknown, now = Date.now()) {
  const parse = (value: unknown) => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Expected YYYY-MM-DD dates');
    const utc = Date.parse(value + 'T00:00:00Z');
    if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0,10) !== value) throw new Error('Invalid calendar date');
    return utc - 19800000;
  };
  const start = parse(from), end = parse(to);
  if (end < start || end + 86400000 - start > 90 * 86400000 || start >= now || end > now) throw new Error('Select a valid reporting period of up to 90 days, ending no later than today');
  return { since: Math.floor(start / 1000), until: Math.floor(Math.min(end + 86400000, now) / 1000) };
}

export async function fetchMetaOrganicInsights(params: {
  facebook: Asset; instagram: Asset; from: string; to: string;
  version?: string; appSecret?: string; fetchImpl?: typeof fetch; now?: number;
}): Promise<{facebook: Insights; instagram: Insights}> {
  const version = params.version || 'v26.0';
  if (!/^v\d+\.0$/.test(version)) throw new Error('Invalid Graph API version');
  const range = resolveOrganicInsightsRange(params.from, params.to, params.now);
  const request = async (id: string, suffix: '' | '/insights', query: Record<string,string>, token: string): Promise<GraphPayload> => {
    if (!/^\d+$/.test(id)) throw new GraphFailure(diagnostic('asset_mismatch'));
    const url = new URL('https://graph.facebook.com/' + version + '/' + id + suffix);
    for (const [key,value] of Object.entries(query)) url.searchParams.set(key,value);
    if (params.appSecret) url.searchParams.set('appsecret_proof', createHmac('sha256', params.appSecret).update(token).digest('hex'));
    const response = await (params.fetchImpl || fetch)(url, { method:'GET', headers:{ Authorization:'Bearer ' + token }, redirect:'error', signal:AbortSignal.timeout(8000) });
    let payload: GraphPayload;
    try { payload = await response.json() as GraphPayload; } catch { throw new GraphFailure(diagnostic('invalid_response',response.status)); }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new GraphFailure(diagnostic('invalid_response',response.status));
    if (!response.ok || payload.error) throw new GraphFailure(diagnostic('provider_error',response.status,numberOrNull(payload.error?.code),numberOrNull(payload.error?.error_subcode)));
    return payload;
  };
  const read = async (platform: Platform, asset: Asset): Promise<Insights> => {
    const result: Insights = { status:'not_configured', profile:null, series:[], diagnostics:[], verifiedAt:null };
    const id = asset.id?.trim(), token = asset.token?.trim();
    if (!id || !token) return result;
    result.status = 'degraded';
    try {
      const fields = platform === 'facebook' ? 'id,name,followers_count' : 'id,name,username,followers_count,media_count';
      const info = await request(id,'',{fields},token);
      if (info.id !== id) throw new GraphFailure(diagnostic('asset_mismatch'));
      result.profile = {id,name:textOrNull(info.name),username:textOrNull(info.username),followers:numberOrNull(info.followers_count),mediaCount:numberOrNull(info.media_count)};
      result.verifiedAt = new Date().toISOString();
    } catch (err) { result.diagnostics.push({step:'profile',error:failure(err)}); return result; }
    const metrics: MetricName[] = platform === 'facebook' ? ['page_follows','page_media_view','page_post_engagements'] : ['reach'];
    const responses = await Promise.allSettled(metrics.map(metric => request(id,'/insights',{metric,period:'day',since:String(range.since),until:String(range.until)},token)));
    responses.forEach((response,index) => {
      const metric = metrics[index]!;
      if (response.status === 'rejected') { result.diagnostics.push({step:metric,error:failure(response.reason)}); return; }
      if (!Array.isArray(response.value.data)) { result.diagnostics.push({step:metric,error:diagnostic('invalid_response')}); return; }
      const item = response.value.data.find(row => row?.name === metric);
      if (item && !Array.isArray(item.values)) { result.diagnostics.push({step:metric,error:diagnostic('invalid_response')}); return; }
      const points = (item?.values || []).flatMap(point => {
        const value = numberOrNull(point?.value);
        return typeof point?.end_time === 'string' && Number.isFinite(Date.parse(point.end_time)) && value !== null ? [{endTime:point.end_time,value}] : [];
      });
      result.series.push({metric,points});
    });
    result.status = result.diagnostics.length ? 'degraded' : 'connected';
    return result;
  };
  const [facebook,instagram] = await Promise.all([read('facebook',params.facebook),read('instagram',params.instagram)]);
  return {facebook,instagram};
}
