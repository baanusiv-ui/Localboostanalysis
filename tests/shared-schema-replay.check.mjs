import {readSection} from '../src/services/retained-sections.mjs';
import {sections} from '../src/services/section-names.mjs';
// Disposable PostgreSQL 17 replay only. No Supabase project credentials or user data.
import {randomBytes,createHmac} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import pg from '../supabase-runtime/node_modules/pg/lib/index.js';
const fixtureUrl=new URL('../supabase/migrations/',import.meta.url);
const org='paanagam',outlet='branch_valayapatty';
const owner='00000000-0000-4000-8000-000000000001',staff='00000000-0000-4000-8000-000000000002',session='00000000-0000-4000-8000-000000000003',staffSession='00000000-0000-4000-8000-000000000004';
test('replay shared migration ledger and verify real PostgreSQL authorization and role isolation',{timeout:30000},async()=>{
 assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.PAANAGAM_SCHEMA_REPLAY_CI,'1');
 const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.PG_FIXTURE_PORT??54330),database:'paanagam_schema_replay_ci',user:'postgres',password:'schema-replay-fixture-only',ssl:false,max:1,connectionTimeoutMillis:5000});
 const c=await pool.connect();
 try{
  assert.equal((await c.query('select current_database() as name')).rows[0].name,'paanagam_schema_replay_ci');
  // Minimal synthetic managed-Auth contract only. Never create or alter auth tables on hosted Supabase.
  await c.query("create role anon nologin; create role authenticated nologin; create role service_role nologin; create schema auth; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz,is_anonymous boolean not null default false,banned_until timestamptz); create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users(id),factor_id uuid,not_after timestamptz,aal text); create table auth.mfa_factors(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id),factor_type text,status text); alter table auth.users enable row level security; alter table auth.sessions enable row level security; alter table auth.mfa_factors enable row level security; revoke all on schema auth from public,anon,authenticated,service_role;");
  const names=readdirSync(fixtureUrl).filter(x=>/^\d{14}_[a-z0-9_]+\.sql$/.test(x)).sort();
  assert.ok(names.length>=14);
  for(const name of names)await c.query(readFileSync(new URL(name,fixtureUrl),'utf8'));
  // Facility store now replays through the canonical migration ledger above; do not apply twice.
  const facilityInsert="insert into pbos.facility_events(organization_id,outlet_id,event_id,actor,kind,body) values($1,$2,$3,$4,'equipment','{}')";
  await c.query(facilityInsert,['other','foreign','10000000-0000-4000-8000-000000000001',owner]);
  await c.query('set role paanagam_pbos_runtime');
  try{
   await c.query(facilityInsert,[org,outlet,'10000000-0000-4000-8000-000000000002',owner]);
   assert.equal((await c.query('select count(*)::int as n from pbos.facility_events')).rows[0].n,1);
   await assert.rejects(c.query(facilityInsert,['other',outlet,'10000000-0000-4000-8000-000000000003',owner]),{code:'42501'});
   await assert.rejects(c.query('delete from pbos.facility_events'),{code:'42501'});
   await assert.rejects(c.query("update pbos.facility_events set body='{}'"),{code:'42501'});
  }finally{await c.query('reset role');}
  for(const role of ['anon','authenticated','service_role','paanagam_pos_runtime']){
   await c.query('set role '+role);
   try{await assert.rejects(c.query('select * from pbos.facility_events'),{code:'42501'});}
   finally{await c.query('reset role');}
  }
  // Economics migration is now in the canonical ledger replay above; do not apply it twice.
  const demand=[{productId:'tea',grossUnitsSold:2}];
  const economics={items:[{productId:'tea',grossUnitsSold:2,postedLineTotalPaise:4000,costedUnits:0,recordedFifoCostPaise:null}],bomReadiness:[{productId:'tea',approvedRecipeCount:1,unverifiedIngredientCount:2,recipeYieldPortions:1}]};
  const check=async(v,gross=4000)=>(await c.query('select pos_pbos_exchange.valid_economics($1::jsonb,$2::jsonb,$3::bigint) as valid',[v===null?null:JSON.stringify(v),JSON.stringify(demand),gross])).rows[0].valid;
  assert.equal(await check(economics),true);
  assert.equal(await check(null),true);
  assert.equal(await check(economics,3999),false);
  assert.equal(await check({...economics,items:[{...economics.items[0],recordedFifoCostPaise:0}]}),false);
  assert.equal(await check({...economics,items:[{...economics.items[0],customerPhone:'fixture'}]}),false);
  assert.equal(await check({...economics,bomReadiness:[{...economics.bomReadiness[0],approvedRecipeCount:2}]}),false);
  const grants=(await c.query("select has_column_privilege('paanagam_pos_runtime','pos_pbos_exchange.candidate_snapshots','economics','INSERT') as writer, has_column_privilege('paanagam_pbos_runtime','pos_pbos_exchange.candidate_snapshots','economics','SELECT') as reader, has_column_privilege('paanagam_pbos_runtime','pos_pbos_exchange.candidate_snapshots','economics','INSERT') as reader_write, has_column_privilege('anon','pos_pbos_exchange.candidate_snapshots','economics','SELECT') as public_read")).rows[0];
  assert.deepEqual(grants,{writer:true,reader:true,reader_write:false,public_read:false});
  const tables=(await c.query("select n.nspname,c.relname,c.relrowsecurity,c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('pos','pbos','pos_pbos_exchange') and c.relkind='r'")).rows;
  assert.ok(tables.length>=12);assert.ok(tables.every(r=>r.relrowsecurity&&r.relforcerowsecurity));
  const roles=(await c.query("select rolname,rolcanlogin,rolsuper,rolbypassrls,rolcreaterole from pg_roles where rolname in ('paanagam_pos_runtime','paanagam_pbos_runtime')")).rows;
  assert.equal(roles.length,2);assert.ok(roles.every(r=>!r.rolcanlogin&&!r.rolsuper&&!r.rolbypassrls&&!r.rolcreaterole));
  for(const app of ['pos','pbos']){
   const q=await c.query("select has_schema_privilege('paanagam_"+app+"_runtime','auth','USAGE') as auth_access,has_function_privilege('paanagam_"+app+"_runtime','"+app+".resolve_active_membership(uuid,uuid,text,text,text)','EXECUTE') as resolver");
   assert.deepEqual(q.rows[0],{auth_access:false,resolver:false});
  }
  // Privileged fixture connection exercises exact SQL resolver semantics. This
  // is not a grant to the real app runtime and is not a hosted Auth end-to-end test.
  await c.query("insert into auth.users(id,email_confirmed_at) values ($1,now()),($2,now())",[owner,staff]);
  await c.query("insert into auth.sessions(id,user_id,aal) values ($1,$2,'aal2'),($3,$4,'aal1')",[session,owner,staffSession,staff]);
  await c.query("insert into auth.mfa_factors(user_id,factor_type,status) values ($1,'totp','verified')",[owner]);
  for(const app of ['pos','pbos'])await c.query("insert into "+app+".auth_memberships(user_id,organization_id,outlet_id,role,status,approval_ref,approved_at) values ($1,$2,$3,'OWNER','active','synthetic-test',now()),($4,$2,$3,$5,'active','synthetic-test',now())",[owner,org,outlet,staff,app==='pos'?'CASHIER':'VIEWER']);
  await c.query("update auth.users set email='paanagamvpt@gmail.com' where id=$1",[owner]);
  await c.query("update auth.sessions set factor_id=(select id from auth.mfa_factors where user_id=$1) where user_id=$1",[owner]);
  const deadline=Math.floor(Date.now()/1000)+20;
  await assert.rejects(c.query("insert into pbos.intelligence_documents values ('other',$1,'pbosAnalytics','unregistered','{}',now())",[outlet]),{code:'23503'});
  await c.query("insert into pbos.opening_scope(organization_id,outlet_id,display_name,public_outlet_slug,currency,timezone,opening_mode,owner_approval_reference) values ('other',$1,'Synthetic','other-test','INR','Asia/Kolkata','FRESH_START','synthetic-test')",[outlet]);
  await c.query("insert into pbos.intelligence_documents values ($1,$2,'pbosAnalytics','fixture','{}',now()),('other',$2,'pbosAnalytics','foreign','{}',now())",[org,outlet]);
  await c.query('set role paanagam_pbos_runtime');
  try{
   const a={ok:true,userId:owner,role:'OWNER',aal:'aal2',organizationId:org,outletId:outlet};
   const runtime={scope:{organizationId:org,outletId:outlet},authorize:async()=>a,query:(...args)=>c.query(...args)};
   assert.equal((await c.query('select count(*)::int as n from pbos.intelligence_documents')).rows[0].n,1);
   for(const name of Object.keys(sections)){
    const rows=await readSection(runtime,'fixture',name);
    if(name==='Executive Dashboard')assert.equal(rows[0].records,1);
   }
   await assert.rejects(readSection(runtime,'fixture','Billing'));
   await assert.rejects(readSection({...runtime,authorize:async()=>({...a,role:'MANAGER'})},'fixture','Executive Dashboard'));
   await assert.rejects(c.query('delete from pbos.intelligence_documents'),{code:'42501'});
  }finally{await c.query('reset role');}
  assert.equal((await c.query('select count(*)::int as n from pbos.section_access')).rows[0].n,Object.keys(sections).length);
  await c.query(readFileSync(new URL('../operations-proposals/pbos-single-factor-owner.sql',fixtureUrl),'utf8'));
  const keys={pos:randomBytes(32),pbos:randomBytes(32)};
  const checkBroker=async(app,expected)=>{
   const other=app==='pos'?'pbos':'pos';
   const sign=(scope,until)=>createHmac('sha256',keys[app]).update(
    ['v1',scope,org,outlet,'aal2',owner,session,until].join(':')).digest();
   const proof=sign(app,deadline);
   const call=async(mac,uid=owner,sid=session,until=deadline)=>(await c.query(
    'select '+app+'.verify_opening_owner($1,$2,$3,$4) as role',[uid,sid,until,mac])).rows[0].role;
   await c.query('set role paanagam_'+app+'_runtime');
   try{
    assert.equal(await call(proof),expected);
    assert.equal(await call(randomBytes(32)),null);
    assert.equal(await call(sign(other,deadline)),null);
    assert.equal(await call(proof,staff),null);
    assert.equal(await call(proof,owner,staffSession),null);
    assert.equal(await call(sign(app,1),owner,session,1),null);
    await assert.rejects(c.query('select * from '+app+'.owner_broker_key'),{code:'42501'});
    await assert.rejects(c.query('select '+other+'.verify_opening_owner($1,$2,$3,$4)',[owner,session,deadline,proof]),{code:'42501'});
   }finally{await c.query('reset role');}
  };
  for(const app of ['pos','pbos']){
   await checkBroker(app,null);
   await c.query('insert into '+app+'.owner_broker_key(material) values ($1)',[keys[app]]);
   await checkBroker(app,'OWNER');
  }
  const resolve=async(app,user=owner,sid=session,aal='aal2',o=org,branch=outlet)=>(await c.query('select '+app+'.resolve_active_membership($1::uuid,$2::uuid,$3,$4,$5) as role',[user,sid,o,branch,aal])).rows[0].role;
  for(const app of ['pos','pbos']){
   assert.equal(await resolve(app),'OWNER');
   assert.equal(await resolve(app,owner,session,'aal1'),null);
   assert.equal(await resolve(app,owner,staffSession),null);
   assert.equal(await resolve(app,owner,session,'aal2',org,'foreign'),null);
   assert.equal(await resolve(app,staff,staffSession,'aal1'),app==='pos'?'CASHIER':'VIEWER');
  }
  // Exercise the new POS rule with a real AAL1 session. Keep PBOS independent.
  for(const role of ['INVENTORY_MANAGER','BRANCH_MANAGER','ADMIN','ACCOUNTANT','PURCHASE_MANAGER','AUDITOR','CASHIER']){
   await c.query('update pos.auth_memberships set role=$1 where user_id=$2',[role,staff]);
   const expected=['INVENTORY_MANAGER','CASHIER'].includes(role)?role:null;
   assert.equal(await resolve('pos',staff,staffSession,'aal1'),expected);
   assert.equal(await resolve('pos',staff,staffSession,'aal1',org,'foreign'),null);
   assert.equal(await resolve('pos',staff,session,'aal1'),null);
   assert.equal(await resolve('pbos',staff,staffSession,'aal1'),'VIEWER');
  }
  await c.query("update auth.mfa_factors set status='unverified' where user_id=$1",[owner]);
  for(const app of ['pos','pbos']){assert.equal(await resolve(app),null);await checkBroker(app,null);}
  await c.query("update auth.mfa_factors set status='verified' where user_id=$1",[owner]);
  await c.query("update auth.sessions set aal='aal1' where id=$1",[session]);
  const singleProof=createHmac('sha256',keys.pbos).update(['v1','pbos',org,outlet,'aal1',owner,session,deadline].join(':')).digest();
  const single=async(mac=singleProof)=>(await c.query('select pbos.verify_single_factor_owner($1,$2,$3,$4) as role',[owner,session,deadline,mac])).rows[0].role;
  await c.query('set role paanagam_pbos_runtime');
  try{
   assert.equal(await single(),'OWNER');
   assert.equal(await single(randomBytes(32)),null);
  }finally{await c.query('reset role');}
  await c.query('set role paanagam_pos_runtime');
  try{await assert.rejects(single(),{code:'42501'});}finally{await c.query('reset role');}
  await c.query("update auth.sessions set not_after=now()-interval '1 second' where id=$1",[session]);
  assert.equal(await single(),null);
  await c.query('update auth.sessions set not_after=null where id=$1',[session]);
  await c.query("update auth.users set banned_until=now()+interval '1 hour' where id=$1",[owner]);
  assert.equal(await single(),null);
  await c.query('update auth.users set banned_until=null where id=$1',[owner]);
  for(const app of ['pos','pbos']){assert.equal(await resolve(app),null);await checkBroker(app,null);}
  await c.query("update auth.sessions set aal='aal2',not_after=now()-interval '1 second' where id=$1",[session]);
  for(const app of ['pos','pbos']){assert.equal(await resolve(app),null);await checkBroker(app,null);}
  await c.query("update auth.sessions set not_after=null where id=$1",[session]);
  for(const change of ["email_confirmed_at=null","is_anonymous=true","banned_until=now()+interval '1 hour'","deleted_at=now()"]){
   await c.query("update auth.users set "+change+" where id=$1",[owner]);
   for(const app of ['pos','pbos']){assert.equal(await resolve(app),null);await checkBroker(app,null);}
   await c.query("update auth.users set email_confirmed_at=now(),is_anonymous=false,banned_until=null,deleted_at=null where id=$1",[owner]);
  }
  await c.query("update pos.auth_memberships set status='revoked' where user_id=$1",[staff]);
  assert.equal(await resolve('pos',staff,staffSession,'aal1'),null);
  assert.equal(await resolve('pbos',staff,staffSession,'aal1'),'VIEWER');
  await c.query("delete from auth.sessions where id=$1",[session]);
  for(const app of ['pos','pbos']){assert.equal(await resolve(app),null);await checkBroker(app,null);}
  for(const role of ['anon','authenticated','service_role','paanagam_pos_runtime','paanagam_pbos_runtime']){
   await c.query('set role '+role);
   try{
    await assert.rejects(c.query('select * from auth.users'),{code:'42501'});
    for(const app of ['pos','pbos'])await assert.rejects(c.query('select * from '+app+'.auth_memberships'),{code:'42501'});
    for(const app of ['pos','pbos'])await assert.rejects(c.query('select '+app+'.resolve_active_membership($1::uuid,$2::uuid,$3,$4,$5)',[owner,session,org,outlet,'aal2']),{code:'42501'});
   }finally{await c.query('reset role');}
  }

  // Replay archived hosted history only in the already-verified disposable CI database.
  // Finance is an application-owned prerequisite, pinned from POS main 9b8edc5.
  const history=new URL('../supabase/hosted-history/',import.meta.url);
  await c.query(readFileSync(new URL('fixtures/finance.sql',history),'utf8'));
  await c.query(readFileSync(new URL('20261217151028_owner_inventory_direct_purchase.sql',history),'utf8'));
  const financeInsert="insert into pos.finance_entries(kind,entry_type,category,direction,amount_paise,payment_method,occurred_on,payee,invoice_ref,description,idempotency_key,fingerprint,created_by) values ('ENTRY','DAILY','RAW_MATERIALS','OUT',100,'CASH',current_date,$1,$2,'synthetic fixture',gen_random_uuid(),'fixture',$3)";
  await c.query(financeInsert,['Fixture Supplier','TEST-1',owner]);
  assert.equal((await c.query("select count(*)::int as n from pos.inventory_invoice_claims where supplier='fixturesupplier' and invoice='TEST-1' and source='finance'")).rows[0].n,1);
  await c.query("insert into pos.inventory_invoice_claims values ('paanagam','branch_valayapatty','fixturesupplier','TEST-2','inventory')");
  await assert.rejects(c.query(financeInsert,['Fixture Supplier','TEST-2',owner]),/DUPLICATE_INVOICE/);
  assert.equal((await c.query("select count(*)::int as n from pos.finance_entries")).rows[0].n,1);
  // Reproduce only the historical backup role prerequisite; no password, no broad grants.
  await c.query('create role paanagam_pos_backup login nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls');
  await c.query(readFileSync(new URL('20261220192647_pos_backup_scoped_exchange_read.sql',history),'utf8'));
  await c.query('alter role paanagam_pos_backup nologin');
  const backup=(await c.query("select has_schema_privilege('paanagam_pos_backup','pos_pbos_exchange','USAGE') as exchange_usage,has_table_privilege('paanagam_pos_backup','pos_pbos_exchange.candidate_snapshots','SELECT') as exchange_read,has_table_privilege('paanagam_pos_backup','pos_pbos_exchange.candidate_snapshots','INSERT,UPDATE,DELETE,TRUNCATE') as exchange_write,has_schema_privilege('paanagam_pos_backup','pbos','USAGE') as pbos_access,has_schema_privilege('paanagam_pos_backup','auth','USAGE') as auth_access")).rows[0];
  assert.deepEqual(backup,{exchange_usage:true,exchange_read:true,exchange_write:false,pbos_access:false,auth_access:false});
  const policy=(await c.query("select qual,cmd,roles::text as roles from pg_policies where schemaname='pos_pbos_exchange' and tablename='candidate_snapshots' and policyname='pos_backup_exchange_read_v1'")).rows[0];
  assert.equal(policy.cmd,'SELECT');assert.equal(policy.roles,'{paanagam_pos_backup}');assert.match(policy.qual,/organization_id.*paanagam/);assert.match(policy.qual,/outlet_id.*branch_valayapatty/);
  await c.query('set role paanagam_pos_backup');
  try{
   await c.query('select count(*) from pos_pbos_exchange.candidate_snapshots');
   await assert.rejects(c.query('delete from pos_pbos_exchange.candidate_snapshots'),{code:'42501'});
   await assert.rejects(c.query('select * from auth.users'),{code:'42501'});
  }finally{await c.query('reset role');}

  // Executable PG17 fixture tests for pending operations proposals (review-only, never applied to hosted DB).
  const proposals=new URL('../supabase/operations-proposals/',import.meta.url);
  await c.query(readFileSync(new URL('whatsapp-inbox.sql',proposals),'utf8'));
  await c.query(readFileSync(new URL('loyalty-summary.sql',proposals),'utf8'));
  await c.query(readFileSync(new URL('access-history.sql',proposals),'utf8'));

  // 1. WhatsApp inbox: invalid payloads, duplicates, disabled binding, tenant isolation, unauthorized roles.
  const validWaBody=JSON.stringify({id:'evt-ok-1',binding:{organisationId:'10',restaurantId:'20',phoneNumberId:'phone-1',wabaId:'waba-1'}});
  await c.query("insert into pbos.whatsapp_binding(organization_id,outlet_id,legacy_org,restaurant_id,phone,waba,enabled) values($1,$2,10,20,'phone-1','waba-1',false)",[org,outlet]);
  await c.query('set role paanagam_pbos_runtime');
  try{
   // Disabled binding must be rejected by RLS policy.
   await assert.rejects(c.query('insert into pbos.whatsapp_inbox(organization_id,outlet_id,event_id,body) values($1,$2,$3,$4::jsonb)',[org,outlet,'evt-ok-1',validWaBody]),{code:'42501'});
  }finally{await c.query('reset role');}
  await c.query("update pbos.whatsapp_binding set enabled=true where organization_id=$1 and outlet_id=$2",[org,outlet]);
  await c.query('set role paanagam_pbos_runtime');
  try{
   await c.query('insert into pbos.whatsapp_inbox(organization_id,outlet_id,event_id,body) values($1,$2,$3,$4::jsonb)',[org,outlet,'evt-ok-1',validWaBody]);
   // Duplicate event_id must fail unique constraint (23505).
   await assert.rejects(c.query('insert into pbos.whatsapp_inbox(organization_id,outlet_id,event_id,body) values($1,$2,$3,$4::jsonb)',[org,outlet,'evt-ok-1',validWaBody]),{code:'23505'});
   // Missing, null, numeric, mismatched body.id and invalid event_id must fail CHECK (23514).
   const badCases=[
    ['evt-miss',JSON.stringify({binding:{organisationId:'10',restaurantId:'20',phoneNumberId:'phone-1',wabaId:'waba-1'}})],
    ['evt-null',JSON.stringify({id:null,binding:{organisationId:'10',restaurantId:'20',phoneNumberId:'phone-1',wabaId:'waba-1'}})],
    ['12345',JSON.stringify({id:12345,binding:{organisationId:'10',restaurantId:'20',phoneNumberId:'phone-1',wabaId:'waba-1'}})],
    ['evt-mismatch',JSON.stringify({id:'other-id',binding:{organisationId:'10',restaurantId:'20',phoneNumberId:'phone-1',wabaId:'waba-1'}})],
    ['bad id!',JSON.stringify({id:'bad id!',binding:{organisationId:'10',restaurantId:'20',phoneNumberId:'phone-1',wabaId:'waba-1'}})],
   ];
   for(const [eid,payload] of badCases){
    await assert.rejects(c.query('insert into pbos.whatsapp_inbox(organization_id,outlet_id,event_id,body) values($1,$2,$3,$4::jsonb)',[org,outlet,eid,payload]),{code:'23514'});
   }
   // Cross-tenant insert must be rejected by RLS (42501).
   await assert.rejects(c.query('insert into pbos.whatsapp_inbox(organization_id,outlet_id,event_id,body) values($1,$2,$3,$4::jsonb)',['other',outlet,'evt-ok-1',validWaBody]),{code:'42501'});
   // Incorrect WABA, phone, restaurant, and outlet bindings must each be rejected by RLS (42501).
   const badBindings=[
    ['evt-bad-waba',{organisationId:'10',restaurantId:'20',phoneNumberId:'phone-1',wabaId:'wrong-waba'}],
    ['evt-bad-phone',{organisationId:'10',restaurantId:'20',phoneNumberId:'wrong-phone',wabaId:'waba-1'}],
    ['evt-bad-rest',{organisationId:'10',restaurantId:'999',phoneNumberId:'phone-1',wabaId:'waba-1'}],
    ['evt-bad-org',{organisationId:'999',restaurantId:'20',phoneNumberId:'phone-1',wabaId:'waba-1'}],
   ];
   for(const [eid,binding] of badBindings){
    await assert.rejects(c.query('insert into pbos.whatsapp_inbox(organization_id,outlet_id,event_id,body) values($1,$2,$3,$4::jsonb)',[org,outlet,eid,JSON.stringify({id:eid,binding})]),{code:'42501'});
   }
   // Read access to whatsapp_inbox is not granted to runtime.
   await assert.rejects(c.query('select * from pbos.whatsapp_inbox'),{code:'42501'});
  }finally{await c.query('reset role');}
  // Concurrent duplicate WhatsApp insertion using two separate database connections.
  const cPool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.PG_FIXTURE_PORT??54330),database:'paanagam_schema_replay_ci',user:'postgres',password:'schema-replay-fixture-only',ssl:false,max:2,connectionTimeoutMillis:5000});
  const [c1,c2]=await Promise.all([cPool.connect(),cPool.connect()]);
  try{
   const raceBody=JSON.stringify({id:'evt-race-1',binding:{organisationId:'10',restaurantId:'20',phoneNumberId:'phone-1',wabaId:'waba-1'}});
   await Promise.all([c1.query('set role paanagam_pbos_runtime'),c2.query('set role paanagam_pbos_runtime')]);
   const results=await Promise.allSettled([
    c1.query('insert into pbos.whatsapp_inbox(organization_id,outlet_id,event_id,body) values($1,$2,$3,$4::jsonb)',[org,outlet,'evt-race-1',raceBody]),
    c2.query('insert into pbos.whatsapp_inbox(organization_id,outlet_id,event_id,body) values($1,$2,$3,$4::jsonb)',[org,outlet,'evt-race-1',raceBody]),
   ]);
   const okCount=results.filter(r=>r.status==='fulfilled').length;
   const dupCount=results.filter(r=>r.status==='rejected'&&r.reason?.code==='23505').length;
   assert.equal(okCount,1);assert.equal(dupCount,1);
  }finally{
   await c1.query('reset role').catch(()=>{});await c2.query('reset role').catch(()=>{});
   c1.release(true);c2.release(true);await cPool.end();
  }
  for(const role of ['anon','authenticated','service_role','paanagam_pos_runtime']){
   await c.query('set role '+role);
   try{await assert.rejects(c.query('select * from pbos.whatsapp_inbox'),{code:'42501'});}
   finally{await c.query('reset role');}
  }

  // Separate WACRM-adapted owner inbox read proposal retains existing append-only scope.
  await c.query(readFileSync(new URL('whatsapp-inbox-read.sql',proposals),'utf8'));
  await c.query("insert into pbos.whatsapp_inbox(organization_id,outlet_id,event_id,body) values('other','foreign','evt-private-other',$1::jsonb)",[JSON.stringify({id:'evt-private-other',binding:{organisationId:'10',restaurantId:'20',phoneNumberId:'phone-1',wabaId:'waba-1'}})]);
  await c.query('set role paanagam_pbos_runtime');
  try{
   const own=(await c.query('select event_id from pbos.whatsapp_inbox order by event_id')).rows;
   assert.deepEqual(own.map(r=>r.event_id),['evt-ok-1','evt-race-1']);
   await assert.rejects(c.query("update pbos.whatsapp_inbox set body='{}'::jsonb"),{code:'42501'});
   await assert.rejects(c.query('delete from pbos.whatsapp_inbox'),{code:'42501'});
  }finally{await c.query('reset role');}
  await c.query("update pbos.whatsapp_binding set enabled=false where organization_id=$1 and outlet_id=$2",[org,outlet]);
  await c.query('set role paanagam_pbos_runtime');
  try{assert.equal((await c.query('select event_id from pbos.whatsapp_inbox')).rowCount,0);}
  finally{await c.query('reset role');}
  await c.query("update pbos.whatsapp_binding set enabled=true where organization_id=$1 and outlet_id=$2",[org,outlet]);
  for(const role of ['anon','authenticated','service_role','paanagam_pos_runtime']){
   await c.query('set role '+role);
   try{await assert.rejects(c.query('select event_id,body from pbos.whatsapp_inbox'),{code:'42501'});}
   finally{await c.query('reset role');}
  }

  // Immutable inbox review evidence: only existing bound message events, no status/foreign or outbound privileges.
  await c.query(readFileSync(new URL('whatsapp-inbox-review.sql',proposals),'utf8'));
  const reviewId='a'.repeat(64),statusId='b'.repeat(64),foreignId='c'.repeat(64);
  for(const [id,kind,organization,branch] of [[reviewId,'message',org,outlet],[statusId,'status',org,outlet],[foreignId,'message','other','foreign']]){
   const body={id,kind,binding:{organisationId:'10',restaurantId:'20',phoneNumberId:'phone-1',wabaId:'waba-1'}};
   await c.query('insert into pbos.whatsapp_inbox(organization_id,outlet_id,event_id,body) values($1,$2,$3,$4::jsonb)',[organization,branch,id,JSON.stringify(body)]);
  }
  const insertReview='insert into pbos.whatsapp_inbox_review(organization_id,outlet_id,event_id,evidence_digest,decision,actor) values($1,$2,$3,$4,$5,$6)';
  await c.query('set role paanagam_pbos_runtime');
  try{
   const args=[org,outlet,reviewId,'d'.repeat(64),'draft_reviewed',owner];
   await c.query(insertReview,args);
   await assert.rejects(c.query(insertReview,args),{code:'23505'});
   await assert.rejects(c.query(insertReview,[org,outlet,statusId,...args.slice(3)]),{code:'42501'});
   await assert.rejects(c.query(insertReview,['other','foreign',foreignId,...args.slice(3)]),{code:'42501'});
   await assert.rejects(c.query(insertReview,[org,outlet,'e'.repeat(64),...args.slice(3)]),{code:'42501'});
   await assert.rejects(c.query("update pbos.whatsapp_inbox_review set decision='human_reviewed'"),{code:'42501'});
   await assert.rejects(c.query('delete from pbos.whatsapp_inbox_review'),{code:'42501'});
   assert.equal((await c.query('select event_id from pbos.whatsapp_inbox_review')).rowCount,1);
  }finally{await c.query('reset role');}
  for(const role of ['anon','authenticated','service_role','paanagam_pos_runtime']){
   await c.query('set role '+role);
   try{await assert.rejects(c.query('select event_id from pbos.whatsapp_inbox_review'),{code:'42501'});}
   finally{await c.query('reset role');}
  }

  // Separate POS aggregate extension must keep permissions disjoint and require an existing source revision.
  await c.query(readFileSync(new URL('pos-pbos-customer-receipt-coverage-candidate.sql',proposals),'utf8'));
  const coverageGrants=(await c.query("select has_column_privilege('paanagam_pos_runtime','pos_pbos_exchange.customer_receipt_coverage_daily','gross_verified_bills','INSERT') as writer,has_table_privilege('paanagam_pbos_runtime','pos_pbos_exchange.customer_receipt_coverage_daily','SELECT') as reader,has_column_privilege('paanagam_pbos_runtime','pos_pbos_exchange.customer_receipt_coverage_daily','gross_verified_bills','INSERT') as reader_write,has_table_privilege('anon','pos_pbos_exchange.customer_receipt_coverage_daily','SELECT') as anon_read")).rows[0];
  assert.deepEqual(coverageGrants,{writer:true,reader:true,reader_write:false,anon_read:false});
  await c.query('set role paanagam_pos_runtime');
  try{await assert.rejects(c.query("insert into pos_pbos_exchange.customer_receipt_coverage_daily values($1,$2,'2020-01-01',2147483647,1,0,1,0)",[org,outlet]),{code:'23503'});}
  finally{await c.query('reset role');}

  // 2. Loyalty summary: POS writes valid past-day; future/cross-outlet/duplicate rejected; latest revision selected.
  await c.query("insert into pos_pbos_exchange.loyalty_daily(organization_id,outlet_id,business_day,revision,members,redemptions,customers,returning_customers) values('other','foreign',(now() at time zone 'Asia/Kolkata')::date - 1,1,9,9,9,9)");
  await c.query('set role paanagam_pos_runtime');
  try{
   await c.query("insert into pos_pbos_exchange.loyalty_daily(organization_id,outlet_id,business_day,revision,members,redemptions,customers,returning_customers) values($1,$2,(now() at time zone 'Asia/Kolkata')::date - 1,1,100,5,25,8)",[org,outlet]);
   // Duplicate revision rejected (23505).
   await assert.rejects(c.query("insert into pos_pbos_exchange.loyalty_daily(organization_id,outlet_id,business_day,revision,members,redemptions,customers,returning_customers) values($1,$2,(now() at time zone 'Asia/Kolkata')::date - 1,1,100,5,25,8)",[org,outlet]),{code:'23505'});
   // Higher revision for same day accepted.
   await c.query("insert into pos_pbos_exchange.loyalty_daily(organization_id,outlet_id,business_day,revision,members,redemptions,customers,returning_customers) values($1,$2,(now() at time zone 'Asia/Kolkata')::date - 1,2,105,6,26,9)",[org,outlet]);
   // Today and future IST dates rejected (42501).
   await assert.rejects(c.query("insert into pos_pbos_exchange.loyalty_daily(organization_id,outlet_id,business_day,revision,members,redemptions,customers,returning_customers) values($1,$2,(now() at time zone 'Asia/Kolkata')::date,1,100,5,25,8)",[org,outlet]),{code:'42501'});
   await assert.rejects(c.query("insert into pos_pbos_exchange.loyalty_daily(organization_id,outlet_id,business_day,revision,members,redemptions,customers,returning_customers) values($1,$2,(now() at time zone 'Asia/Kolkata')::date + 1,1,100,5,25,8)",[org,outlet]),{code:'42501'});
   // Cross-outlet insert rejected (42501).
   await assert.rejects(c.query("insert into pos_pbos_exchange.loyalty_daily(organization_id,outlet_id,business_day,revision,members,redemptions,customers,returning_customers) values('other',$1,(now() at time zone 'Asia/Kolkata')::date - 1,1,1,0,1,0)",[outlet]),{code:'42501'});
   await assert.rejects(c.query("insert into pos_pbos_exchange.loyalty_daily(organization_id,outlet_id,business_day,revision,members,redemptions,customers,returning_customers) values($1,$2,(now() at time zone 'Asia/Kolkata')::date - 1,3,100,5,5,9)",[org,outlet]),{code:'23514'});
  }finally{await c.query('reset role');}
  await c.query('set role paanagam_pbos_runtime');
  try{
   assert.equal((await c.query('select count(*)::int as n from pos_pbos_exchange.loyalty_daily')).rows[0].n,2);
   const latest=(await c.query("select members,redemptions,customers,returning_customers from pos_pbos_exchange.loyalty_daily where organization_id=$1 and outlet_id=$2 and business_day<(now() at time zone 'Asia/Kolkata')::date order by business_day desc,revision desc limit 1",[org,outlet])).rows[0];
   assert.deepEqual(latest,{members:105,redemptions:6,customers:26,returning_customers:9});
   await assert.rejects(c.query("insert into pos_pbos_exchange.loyalty_daily(organization_id,outlet_id,business_day,revision,members,redemptions,customers,returning_customers) values($1,$2,(now() at time zone 'Asia/Kolkata')::date - 2,1,1,0,1,0)",[org,outlet]),{code:'42501'});
  }finally{await c.query('reset role');}
  for(const role of ['anon','authenticated','service_role']){
   await c.query('set role '+role);
   try{await assert.rejects(c.query('select * from pos_pbos_exchange.loyalty_daily'),{code:'42501'});}
   finally{await c.query('reset role');}
  }

  // 3. access-history.sql: column-scoped read on pbos.section_access for own outlet only; actor column denied.
  await c.query("insert into pbos.section_access(organization_id,outlet_id,actor,section) values($1,$2,$3,'Executive Dashboard'),($4,'foreign',$5,'Executive Dashboard')",[org,outlet,owner,'other',owner]);
  await c.query('set role paanagam_pbos_runtime');
  try{
   const seen=(await c.query('select organization_id,outlet_id,section,accessed_at from pbos.section_access')).rows;
   assert.ok(seen.length>=1);
   assert.ok(seen.every(r=>r.organization_id===org&&r.outlet_id===outlet));
   await assert.rejects(c.query('select actor from pbos.section_access'),{code:'42501'});
  }finally{await c.query('reset role');}
  for(const role of ['anon','authenticated','service_role','paanagam_pos_runtime']){
   await c.query('set role '+role);
   try{await assert.rejects(c.query('select organization_id from pbos.section_access'),{code:'42501'});}
   finally{await c.query('reset role');}
  }
 }finally{c.release(true);await pool.end();}
});
