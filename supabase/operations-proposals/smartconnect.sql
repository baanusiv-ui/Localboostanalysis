-- Proposal only. Requires separate approval before execution.
create table pbos.smartconnect_snapshots (
 organization_id text not null, outlet_id text not null, sync_key text not null,
 actor uuid not null, observed_at timestamptz not null,
 received_at timestamptz not null default clock_timestamp(),
 body jsonb not null check(jsonb_typeof(body)='object' and octet_length(body::text)<=16384),
 primary key(organization_id,outlet_id,sync_key)
);
alter table pbos.smartconnect_snapshots enable row level security;
alter table pbos.smartconnect_snapshots force row level security;
revoke all on pbos.smartconnect_snapshots from public,anon,authenticated,service_role;
grant select,insert(organization_id,outlet_id,sync_key,actor,observed_at,body)
 on pbos.smartconnect_snapshots to paanagam_pbos_runtime;
create policy smartconnect_read on pbos.smartconnect_snapshots for select to paanagam_pbos_runtime
 using(organization_id='paanagam' and outlet_id='branch_valayapatty');
create policy smartconnect_append on pbos.smartconnect_snapshots for insert to paanagam_pbos_runtime
 with check(organization_id='paanagam' and outlet_id='branch_valayapatty');
create index smartconnect_latest on pbos.smartconnect_snapshots
 (organization_id,outlet_id,observed_at desc,received_at desc);
