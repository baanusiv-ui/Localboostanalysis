import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchMetaOrganicInsights, resolveOrganicInsightsRange } from '../src/services/meta-organic-insights.ts';

const dates = { from:'2026-12-01', to:'2026-12-07', now:Date.parse('2026-12-08T12:00:00Z') };
test('organic range validates calendar days and IST bounds', () => {
  assert.equal(resolveOrganicInsightsRange(dates.from,dates.to,dates.now).since,Date.parse('2026-12-01T00:00:00+05:30')/1000);
  assert.throws(() => resolveOrganicInsightsRange('2026-02-30',dates.to,dates.now));
  assert.throws(() => resolveOrganicInsightsRange('2026-01-01',dates.to,dates.now));
  assert.throws(() => resolveOrganicInsightsRange(dates.to,dates.from,dates.now));
});
test('organic Meta profile and metric failures are independent and diagnostics redact tokens', async () => {
  const calls: string[] = [];
  const fake: typeof fetch = async (input,init) => {
    const url = new URL(String(input));
    assert.equal(url.hostname,'graph.facebook.com');
    assert.equal(init?.method,'GET');
    assert.equal(init?.redirect,'error');
    assert.equal(url.searchParams.has('access_token'),false);
    assert.equal(url.searchParams.has('appsecret_proof'),true);
    const auth = new Headers(init?.headers).get('Authorization');
    assert.equal(auth,url.pathname.includes('/123')?'Bearer page-secret':'Bearer ig-secret');
    calls.push(url.pathname);
    const metric = url.searchParams.get('metric');
    if (!metric) return Response.json({ id:url.pathname.endsWith('/123')?'123':'456', followers_count:0 });
    if (metric==='page_post_engagements') return Response.json({error:{code:100,error_subcode:33,message:'secret must not escape'}},{status:400});
    return Response.json({data:metric==='reach'?[]:[{name:metric,values:[{end_time:'2026-12-02T08:00:00Z',value:0},{end_time:'2026-12-03T08:00:00Z',value:null}]}]});
  };
  const result = await fetchMetaOrganicInsights({...dates,facebook:{id:'123',token:'page-secret'},instagram:{id:'456',token:'ig-secret'},appSecret:'app-secret',fetchImpl:fake});
  assert.equal(result.facebook.status,'degraded');
  assert.equal(result.instagram.status,'connected');
  assert.equal(result.facebook.profile?.followers,0);
  assert.equal(result.facebook.series[0]?.points[0]?.value,0);
  assert.equal(result.facebook.series[0]?.points.length,1);
  assert.deepEqual(result.instagram.series[0]?.points,[]);
  assert.equal(result.facebook.diagnostics[0]?.error.code,100);
  assert.equal(result.facebook.diagnostics[0]?.error.subcode,33);
  assert.equal(JSON.stringify(result).includes('secret'),false);
  assert.equal(calls.length,6);
});
test('missing or mismatched assets never produce a connected status', async () => {
  let calls = 0;
  const fake: typeof fetch = async () => { calls++; return Response.json({id:'999'}); };
  const result = await fetchMetaOrganicInsights({...dates,facebook:{id:'123',token:'page-secret'},instagram:{},fetchImpl:fake});
  assert.equal(result.facebook.status,'degraded');
  assert.equal(result.facebook.diagnostics[0]?.error.reason,'asset_mismatch');
  assert.equal(result.instagram.status,'not_configured');
  assert.equal(calls,1);
});
