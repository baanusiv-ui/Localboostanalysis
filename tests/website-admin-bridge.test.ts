import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {fetchWebsiteAdminOverview} from '../src/services/website-admin-bridge.ts';

test('website admin federation is scoped, signed, and allowlists response fields', async()=>{
 const keys=['PBOS_WEBSITE_ADMIN_BRIDGE_KEY','PBOS_WEBSITE_ADMIN_FIREBASE_UID','PBOS_WEBSITE_ADMIN_ORG_ID'] as const;
 const original=keys.map(k=>process.env[k]);
 try{
  for(const k of keys)delete process.env[k];
  let calls=0;
  const neverFetch:typeof fetch=async()=>{calls++;throw new Error('Unexpected upstream request');};
  const actor={uid:'fixture-owner',organisationId:123};
  assert.equal((await fetchWebsiteAdminOverview(actor,neverFetch)).state,'configuration_required');
  const secret=['isolated','unit','test','bridge','credential','fixture'].join('-');
  process.env[keys[0]]=secret;process.env[keys[1]]=actor.uid;process.env[keys[2]]=String(actor.organisationId);
  assert.equal((await fetchWebsiteAdminOverview({...actor,uid:'other'},neverFetch)).state,'access_denied');
  assert.equal((await fetchWebsiteAdminOverview({...actor,organisationId:456},neverFetch)).state,'access_denied');
  assert.equal(calls,0);
  const fake:typeof fetch=async(input,init)=>{
    assert.equal(String(input),'https://admin.96degree.co.in/api/admin/overview');
    assert.equal(init?.method,'GET');assert.equal(init?.redirect,'error');
    const h=new Headers(init?.headers);
    assert.equal(h.get('x-pbos-actor'),actor.uid);
    assert.equal(h.get('x-pbos-org'),'123');
    assert.equal(h.get('x-pbos-signature'),createHmac('sha256',secret).update(['v1','GET','/api/admin/overview',h.get('x-pbos-timestamp'),actor.uid,'123'].join('\n')).digest('hex'));
    return new Response(JSON.stringify({ok:true,ownerEmail:'fixture@example.test',analytics:{pageViews:4,menuViews:0},menu:{items:[{}],status:'ok'},offers:[],integrations:[{key:'fixture',label:'Example',status:'unconfigured',credential:'private-fixture'}]}));
  };
  const result=await fetchWebsiteAdminOverview(actor,fake);
  assert.equal(result.state,'connected');
  if(result.state==='connected'){assert.equal(result.analytics.pageViews,4);assert.equal(result.analytics.menuViews,0);assert.equal(result.analytics.chatbotQueries,null);assert.equal(result.menu.count,1);assert.equal('ownerEmail' in result,false);assert.equal('credential' in result.integrations[0],false);}
  assert.equal((await fetchWebsiteAdminOverview(actor,async()=>new Response('',{status:403}))).state,'upstream_unavailable');
 }finally{keys.forEach((k,i)=>{if(original[i]===undefined)delete process.env[k];else process.env[k]=original[i];});}
});
