-- SOURCE PROPOSAL ONLY: review and register in the shared migration ledger before hosted application.
-- Replay only in disposable CI until owner approval; no existing data altered.
create table pbos.facility_events (
 organization_id text not null,
 outlet_id text not null,
 event_id uuid not null,
 actor uuid not null,
 kind text not null check(kind in ('equipment','housekeeping','compliance')),
 body jsonb not null check(jsonb_typeof(body)='object' and octet_length(body::text)<=4096),
 recorded_at timestamptz not null default clock_timestamp(),
 primary key(organization_id,outlet_id,event_id)
);
alter table pbos.facility_events enable row level security;
alter table pbos.facility_events force row level security;
revoke all on pbos.facility_events from public,anon,authenticated,service_role;
grant select on pbos.facility_events to paanagam_pbos_runtime;
grant insert(organization_id,outlet_id,event_id,actor,kind,body) on pbos.facility_events to paanagam_pbos_runtime;
create policy facility_read on pbos.facility_events for select to paanagam_pbos_runtime
 using(organization_id='paanagam' and outlet_id='branch_valayapatty');
create policy facility_append on pbos.facility_events for insert to paanagam_pbos_runtime
 with check(organization_id='paanagam' and outlet_id='branch_valayapatty');
create index facility_events_recent on pbos.facility_events(organization_id,outlet_id,kind,recorded_at desc,event_id);
comment on table pbos.facility_events is 'Owner-MFA manual facility observations; append-only, no staff payroll, CCTV footage, raw identifiers or sensor credentials.';
