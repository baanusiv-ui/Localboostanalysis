-- One irreversible claim per reviewed inbound event. Parent deletion removes metadata.
begin;
create table pbos.whatsapp_dispatch (
 organization_id text not null, outlet_id text not null, event_id text not null,
 actor uuid not null, reply_digest text not null check(reply_digest ~ '^[a-f0-9]{64}$'),
 claimed_at timestamptz not null default clock_timestamp(),
 state text not null default 'pending' check(state in ('pending','accepted','rejected','unknown')),
 provider_id text, finished_at timestamptz,
 primary key (organization_id,outlet_id,event_id),
 foreign key (organization_id,outlet_id,event_id)
 references pbos.whatsapp_inbox_review(organization_id,outlet_id,event_id) on delete cascade,
 check ((state='accepted')=(provider_id is not null)),
 check ((state='pending')=(finished_at is null))
);
alter table pbos.whatsapp_dispatch enable row level security;
alter table pbos.whatsapp_dispatch force row level security;
revoke all on pbos.whatsapp_dispatch from public,anon,authenticated,service_role,paanagam_pbos_runtime;
grant select, insert(organization_id,outlet_id,event_id,actor,reply_digest),
 update(state,provider_id,finished_at) on pbos.whatsapp_dispatch to paanagam_pbos_runtime;
create policy scoped on pbos.whatsapp_dispatch as restrictive for all to paanagam_pbos_runtime
 using (organization_id='paanagam' and outlet_id='branch_valayapatty')
 with check (organization_id='paanagam' and outlet_id='branch_valayapatty');
create policy lookup on pbos.whatsapp_dispatch for select to paanagam_pbos_runtime using (true);
create policy claim on pbos.whatsapp_dispatch for insert to paanagam_pbos_runtime
 with check (exists(select 1 from pbos.whatsapp_inbox_review r
 where (r.organization_id,r.outlet_id,r.event_id,r.actor) =
 (whatsapp_dispatch.organization_id,whatsapp_dispatch.outlet_id,whatsapp_dispatch.event_id,whatsapp_dispatch.actor)
 and r.decision in ('draft_reviewed','human_reviewed')));
create policy finish on pbos.whatsapp_dispatch for update to paanagam_pbos_runtime
 using (state='pending') with check (state in ('accepted','rejected','unknown'));
commit;
