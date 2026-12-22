-- Proposal only. No identity supplied. Separate approval for DDL, binding and retention required.
create table pbos.whatsapp_binding(
 organization_id text not null,outlet_id text not null,legacy_org integer not null check(legacy_org>0),
 restaurant_id integer not null check(restaurant_id>0),phone text not null unique,waba text not null,
 enabled boolean not null default false,primary key(organization_id,outlet_id)
);
create table pbos.whatsapp_inbox(
 organization_id text not null,outlet_id text not null,
 event_id text not null check(event_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
 body jsonb not null check(
  coalesce(
   jsonb_typeof(body)='object'
   and (body ? 'id')
   and jsonb_typeof(body->'id')='string'
   and (body->>'id') is not null
   and (body->>'id')=event_id,
   false
  )
 ),
 received_at timestamptz not null default clock_timestamp(),
 primary key(organization_id,outlet_id,event_id)
);
-- Retention support index: prune expired webhook payloads via approved maintenance job (do not auto-delete without owner policy).
create index whatsapp_inbox_received_at_idx on pbos.whatsapp_inbox (organization_id, outlet_id, received_at);
alter table pbos.whatsapp_binding enable row level security;
alter table pbos.whatsapp_binding force row level security;
alter table pbos.whatsapp_inbox enable row level security;
alter table pbos.whatsapp_inbox force row level security;
revoke all on pbos.whatsapp_binding,pbos.whatsapp_inbox from public,anon,authenticated,service_role;
grant select on pbos.whatsapp_binding to paanagam_pbos_runtime;
grant insert(organization_id,outlet_id,event_id,body) on pbos.whatsapp_inbox to paanagam_pbos_runtime;
create policy binding_read on pbos.whatsapp_binding for select to paanagam_pbos_runtime
 using(organization_id='paanagam' and outlet_id='branch_valayapatty');
create policy inbox_append on pbos.whatsapp_inbox for insert to paanagam_pbos_runtime
 with check(organization_id='paanagam' and outlet_id='branch_valayapatty' and exists(
  select 1 from pbos.whatsapp_binding b where b.organization_id=whatsapp_inbox.organization_id and b.outlet_id=whatsapp_inbox.outlet_id
  and b.enabled and b.legacy_org::text=body#>>'{binding,organisationId}' and b.restaurant_id::text=body#>>'{binding,restaurantId}'
  and b.phone=body#>>'{binding,phoneNumberId}' and b.waba=body#>>'{binding,wabaId}'));
