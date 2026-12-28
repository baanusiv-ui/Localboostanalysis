-- PBOS only. Independent assurance domain, no direct auth table grants.
create function pbos.verify_single_factor_owner(uid uuid, sid uuid, deadline bigint, proof bytea)
returns text language plpgsql security definer strict set search_path='' as $broker$
declare
 stamp bigint := floor(extract(epoch from clock_timestamp()));
 expected bytea;
begin
 if deadline <= stamp or deadline > stamp+30 or octet_length(proof)<>32 then return null; end if;
 select extensions.hmac(convert_to(
   'v1:pbos:paanagam:branch_valayapatty:aal1:'||uid::text||':'||sid::text||':'||deadline::text,
   'UTF8'),material,'sha256') into expected from pbos.owner_broker_key where singleton;
 if expected is null or sha256(expected) <> sha256(proof) then return null; end if;
 if exists (
  select 1 from pbos.auth_memberships m
  join auth.users u on u.id=m.user_id
  join auth.sessions s on s.user_id=u.id and s.id=sid
  where m.user_id=uid and m.organization_id='paanagam' and m.outlet_id='branch_valayapatty'
  and m.role='OWNER' and m.status='active' and lower(u.email)='paanagamvpt@gmail.com'
  and u.email_confirmed_at is not null and u.deleted_at is null and u.is_anonymous is false
  and (u.banned_until is null or u.banned_until<=clock_timestamp())
  and s.aal::text='aal1' and (s.not_after is null or s.not_after>clock_timestamp())
 ) then return 'OWNER'; end if;
 return null;
end $broker$;
revoke all on function pbos.verify_single_factor_owner(uuid,uuid,bigint,bytea)
 from public,anon,authenticated,service_role,paanagam_pos_runtime,paanagam_pbos_runtime;
grant execute on function pbos.verify_single_factor_owner(uuid,uuid,bigint,bytea) to paanagam_pbos_runtime;
