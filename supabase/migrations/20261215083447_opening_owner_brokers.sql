-- Only the backend verifying a live Supabase token can sign a short-lived
-- membership lookup. No GUC or client-supplied role, scope or AAL is trusted.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table pos.owner_broker_key (
 singleton boolean primary key default true check(singleton),
 material bytea not null check(octet_length(material)=32)
);
alter table pos.owner_broker_key enable row level security;
alter table pos.owner_broker_key force row level security;
revoke all on pos.owner_broker_key from public,anon,authenticated,service_role,paanagam_pos_runtime,paanagam_pbos_runtime;

create function pos.verify_opening_owner(uid uuid, sid uuid, deadline bigint, proof bytea)
returns text language plpgsql security definer strict set search_path='' as $broker$
declare
 stamp bigint := floor(extract(epoch from clock_timestamp()));
 expected bytea;
begin
 if deadline <= stamp or deadline > stamp+30 or octet_length(proof)<>32 then return null; end if;
 select extensions.hmac(convert_to(
   'v1:pos:paanagam:branch_valayapatty:aal2:'||uid::text||':'||sid::text||':'||deadline::text,
   'UTF8'),material,'sha256') into expected from pos.owner_broker_key where singleton;
 if expected is null or sha256(expected) <> sha256(proof) then return null; end if;
 if pos.resolve_active_membership(uid,sid,'paanagam','branch_valayapatty','aal2')='OWNER'
 and exists (select from auth.users u join auth.sessions s on s.user_id=u.id
 join auth.mfa_factors f on f.id=s.factor_id and f.user_id=u.id
 where u.id=uid and s.id=sid and lower(u.email)='paanagamvpt@gmail.com'
 and f.factor_type::text='totp' and f.status::text='verified')
 then return 'OWNER'; end if;
 return null;
end $broker$;
revoke all on function pos.verify_opening_owner(uuid,uuid,bigint,bytea) from public,anon,authenticated,service_role,paanagam_pos_runtime,paanagam_pbos_runtime;
grant execute on function pos.verify_opening_owner(uuid,uuid,bigint,bytea) to paanagam_pos_runtime;

create table pbos.owner_broker_key (
 singleton boolean primary key default true check(singleton),
 material bytea not null check(octet_length(material)=32)
);
alter table pbos.owner_broker_key enable row level security;
alter table pbos.owner_broker_key force row level security;
revoke all on pbos.owner_broker_key from public,anon,authenticated,service_role,paanagam_pos_runtime,paanagam_pbos_runtime;

create function pbos.verify_opening_owner(uid uuid, sid uuid, deadline bigint, proof bytea)
returns text language plpgsql security definer strict set search_path='' as $broker$
declare
 stamp bigint := floor(extract(epoch from clock_timestamp()));
 expected bytea;
begin
 if deadline <= stamp or deadline > stamp+30 or octet_length(proof)<>32 then return null; end if;
 select extensions.hmac(convert_to(
   'v1:pbos:paanagam:branch_valayapatty:aal2:'||uid::text||':'||sid::text||':'||deadline::text,
   'UTF8'),material,'sha256') into expected from pbos.owner_broker_key where singleton;
 if expected is null or sha256(expected) <> sha256(proof) then return null; end if;
 if pbos.resolve_active_membership(uid,sid,'paanagam','branch_valayapatty','aal2')='OWNER'
 and exists (select from auth.users u join auth.sessions s on s.user_id=u.id
 join auth.mfa_factors f on f.id=s.factor_id and f.user_id=u.id
 where u.id=uid and s.id=sid and lower(u.email)='paanagamvpt@gmail.com'
 and f.factor_type::text='totp' and f.status::text='verified')
 then return 'OWNER'; end if;
 return null;
end $broker$;
revoke all on function pbos.verify_opening_owner(uuid,uuid,bigint,bytea) from public,anon,authenticated,service_role,paanagam_pos_runtime,paanagam_pbos_runtime;
grant execute on function pbos.verify_opening_owner(uuid,uuid,bigint,bytea) to paanagam_pbos_runtime;
