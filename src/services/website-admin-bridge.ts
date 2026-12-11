import { createHmac } from 'node:crypto';

const ADMIN_ORIGIN = 'https://admin.96degree.co.in';
const OVERVIEW_PATH = '/api/admin/overview';

export async function fetchWebsiteAdminOverview(actor: {uid:string; organisationId:number}, fetcher:typeof fetch = fetch) {
  const secret = process.env.PBOS_WEBSITE_ADMIN_BRIDGE_KEY;
  const expectedUid = process.env.PBOS_WEBSITE_ADMIN_FIREBASE_UID;
  const expectedOrg = process.env.PBOS_WEBSITE_ADMIN_ORG_ID;
  if (!secret || secret.length < 32 || !expectedUid || !expectedOrg)
    return {state:'configuration_required' as const};
  if(actor.uid !== expectedUid || String(actor.organisationId) !== expectedOrg)
    return {state:'access_denied' as const};
  const timestamp = String(Date.now());
  const signature = createHmac('sha256',secret).update(['v1','GET',OVERVIEW_PATH,timestamp,actor.uid,expectedOrg].join('\n')).digest('hex');
  try {
    const response = await fetcher(ADMIN_ORIGIN+OVERVIEW_PATH,{
      method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),
      headers:{accept:'application/json','x-pbos-timestamp':timestamp,'x-pbos-actor':actor.uid,'x-pbos-org':expectedOrg,'x-pbos-signature':signature}
    });
    if(!response.ok) return {state:'upstream_unavailable' as const,httpStatus:response.status};
    const data=await response.json() as Record<string,any>;
    if(data.ok!==true || !data.analytics || !Array.isArray(data.integrations)) return {state:'upstream_unavailable' as const};
    // Allowlist display fields only. Do not forward credentials, owner email, or customer records.
    const metric = (v:unknown) => typeof v==='number' && Number.isFinite(v) && v>=0 ? v : null;
    const label = (v:unknown) => typeof v==='string' ? v.slice(0,160) : '';
    return {state:'connected' as const,checkedAt:new Date().toISOString(),
      analytics:Object.fromEntries(['pageViews','menuViews','whatsappClicks','directionClicks','chatbotQueries'].map(k=>[k,metric(data.analytics[k])])),
      menu:{status:label(data.menu?.status),count:Array.isArray(data.menu?.items)?data.menu.items.length:null,syncedAt:label(data.menu?.syncedAt)},
      offerCount:Array.isArray(data.offers)?data.offers.length:null,
      integrations:data.integrations.slice(0,30).map((x:any)=>({key:label(x.key),label:label(x.label),status:label(x.status),lastSyncedAt:label(x.lastSyncedAt)}))
    };
  } catch { return {state:'upstream_unavailable' as const}; }
}
