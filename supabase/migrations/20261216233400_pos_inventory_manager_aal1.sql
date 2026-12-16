-- Forward migration for the POS resolver only. Source: paanagam-ai-pos
-- 9f82835, supabase-runtime/staff_role_mfa_upgrade.sql, part 1.
-- The application broker depends on installation-specific staff objects.
-- Verify that broker separately before release. PBOS stays unchanged.
-- Refuse to overwrite a resolver that differs from the known ledger state (or this migration's own result).
do $guard$
declare def text; expected_body text := $reviewed$select m.role
from pos.auth_memberships m
join auth.users u on u.id = m.user_id
join auth.sessions sess on sess.user_id = u.id and sess.id = p_session_id
where m.user_id = p_user_id and m.organization_id = p_org and m.outlet_id = p_outlet
and m.status = 'active'
and u.email_confirmed_at is not null and u.deleted_at is null and u.is_anonymous is false
and (u.banned_until is null or u.banned_until <= now())
and (sess.not_after is null or sess.not_after > now())
and p_verified_aal in ('aal1','aal2')
and (m.role not in ('SUPER_ADMIN','OWNER','ADMIN','FRANCHISE_OWNER','BRANCH_MANAGER','ACCOUNTANT','PURCHASE_MANAGER','MARKETING_MANAGER','AUDITOR') or
(p_verified_aal = 'aal2' and sess.aal::text = 'aal2' and exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.factor_type::text = 'totp' and f.status::text = 'verified')))$reviewed$;
begin
 select p.prosrc into def
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='pos' and p.proname='resolve_active_membership'
 and pg_get_function_identity_arguments(p.oid)='p_user_id uuid, p_session_id uuid, p_org text, p_outlet text, p_verified_aal text'
 and p.prolang=(select oid from pg_language where lanname='sql')
 and p.provolatile='s' and not p.prosecdef and not p.proisstrict
 and p.prorettype='text'::regtype and p.proconfig=array['search_path=""'];
 if def is null then raise exception 'pos.resolve_active_membership differs from the reviewed ledger definition; review before changing'; end if;
 if btrim(def,E'\n\r\t ') <> expected_body
 and btrim(def,E'\n\r\t ') <> replace(expected_body,'''ACCOUNTANT'',''PURCHASE_MANAGER''','''ACCOUNTANT'',''INVENTORY_MANAGER'',''PURCHASE_MANAGER''') then
  raise exception 'pos.resolve_active_membership differs from the reviewed ledger definition; review before changing';
 end if;
end $guard$;

create or replace function pos.resolve_active_membership(p_user_id uuid, p_session_id uuid, p_org text, p_outlet text, p_verified_aal text)
returns text language sql stable security invoker set search_path = '' as $fn$
select m.role
from pos.auth_memberships m
join auth.users u on u.id = m.user_id
join auth.sessions sess on sess.user_id = u.id and sess.id = p_session_id
where m.user_id = p_user_id and m.organization_id = p_org and m.outlet_id = p_outlet
and m.status = 'active'
and u.email_confirmed_at is not null and u.deleted_at is null and u.is_anonymous is false
and (u.banned_until is null or u.banned_until <= now())
and (sess.not_after is null or sess.not_after > now())
and p_verified_aal in ('aal1','aal2')
and (m.role not in ('SUPER_ADMIN','OWNER','ADMIN','FRANCHISE_OWNER','BRANCH_MANAGER','ACCOUNTANT','PURCHASE_MANAGER','MARKETING_MANAGER','AUDITOR') or
(p_verified_aal = 'aal2' and sess.aal::text = 'aal2' and exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.factor_type::text = 'totp' and f.status::text = 'verified')))
$fn$;
revoke all on function pos.resolve_active_membership(uuid,uuid,text,text,text) from public,anon,authenticated,service_role;
