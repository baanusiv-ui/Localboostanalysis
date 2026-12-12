import { beforeAll, afterAll, expect, test, vi } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import { pbosProtectedRouter } from '../../src/routes/pbos';
import { setAuthMemberResolverForTests } from '../../src/middleware/auth';
import { adminAuth } from '../../src/lib/firebase-admin';
import { NAV_SECTIONS } from '../../src/config/navigation';
import { ROUTE_REGISTRY } from '../../src/config/routeRegistry';

// The original operational POS acceptance suite remains in Git history.
// PBOS is Intelligence & Growth only. These tests exercise the real mounted router
// with authenticated fixture identities, not production credentials or writes.
let server: Server;
let base: string;
const roles = ['owner','manager','cashier','accountant'] as const;
beforeAll(async () => {
  vi.spyOn(adminAuth, 'verifyIdToken').mockImplementation(async token => {
    if (!roles.includes(token as typeof roles[number])) throw Error('Invalid fixture token');
    return {uid:'fixture-'+token,email:token+'@fixture.test',email_verified:true} as any;
  });
  setAuthMemberResolverForTests(async ({uid}) => ({
    organisationId:500, role:uid.replace('fixture-','') as typeof roles[number],
    assignedOutletIds:['valayapatty-main'], authorizedOutletIds:['valayapatty-main'], status:'active'
  }));
  const api=express();
  api.use(express.json());
  api.use('/api/v1/pbos',pbosProtectedRouter);
  api.use((_req,res)=>res.status(404).json({code:'NOT_FOUND'}));
  server=await new Promise<Server>(resolve=>{const listener=api.listen(0,'127.0.0.1',()=>resolve(listener));});
  base='http://127.0.0.1:'+(server.address() as {port:number}).port;
});
afterAll(async()=>{
  setAuthMemberResolverForTests(null);
  vi.restoreAllMocks();
  if(server)await new Promise<void>(resolve=>server.close(()=>resolve()));
});

const request=(path:string,method:string,role:string|null='owner',org=500)=>{
  const headers:Record<string,string>={'X-Organisation-Id':String(org),'X-Outlet-Id':'valayapatty-main'};
  if(role)headers.Authorization='Bearer '+role;
  if(method!=='GET')headers['Content-Type']='application/json';
  return fetch(base+'/api/v1/pbos'+path,{method,headers,body:method==='GET'?undefined:JSON.stringify({idempotencyKey:'retired-synthetic-operation'})});
};

const retiredCases = [
  ['GET','/pos/workspace'],
  ['POST','/bills'],
  ['POST','/bills/nonexistent/cancel-pending'],
  ['GET','/pos/shifts'],
  ['POST','/pos/shifts/close'],
  ['POST','/pos/refunds'],
  ['POST','/cashier-shifts/fixture/close'],
  ['GET','/finance/ledger'],
  ['POST','/finance/expenses'],
  ['POST','/finance/capital'],
  ['POST','/finance/capital/actions'],
  ['POST','/finance/capital/terms'],
  ['POST','/finance/capital/schedules'],
] as const;
test.each(retiredCases)('%s %s is retired even for authenticated privileged roles',async(method,path)=>{
  for(const role of roles){
    const response=await request(path,method,role);
    expect(response.status).toBe(410);
    expect(await response.json()).toMatchObject({ok:false,code:'PBOS_TRANSACTION_MODULE_RETIRED'});
  }
});
test('retired endpoints still require authentication and matching organisation',async()=>{
  expect((await request('/bills','POST',null)).status).toBe(401);
  expect((await request('/bills','POST','owner',501)).status).toBe(403);
});
test('retained navigation and route registry cannot expose canonical POS transaction components',()=>{
  const excluded=['billing','pos','orders','finance','inventory_purchases','recipes_sop','staff_operations'];
  expect(NAV_SECTIONS).toHaveLength(12);
  for(const section of NAV_SECTIONS){
    expect(excluded).not.toContain(section.id);
    for(const sub of section.subTabs){
      const route=ROUTE_REGISTRY[`${section.id}:${sub.id}`];
      expect(route).toBeDefined();
      expect(route.mappedComponents).not.toEqual(expect.arrayContaining(['CanonicalPosBillingModule']));
      expect(route.mappedComponents.some(name=>/^Canonical(PosBilling|Shift|Accounting|Capital)Module$/.test(name))).toBe(false);
    }
  }
});
