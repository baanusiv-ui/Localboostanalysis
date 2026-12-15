create function pos.resolve_active_membership(p_user_id uuid, p_session_id uuid, p_org text, p_outlet text, p_verified_aal text)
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
and (m.role not in ('SUPER_ADMIN','OWNER','ADMIN','FRANCHISE_OWNER','BRANCH_MANAGER','ACCOUNTANT','INVENTORY_MANAGER','PURCHASE_MANAGER','MARKETING_MANAGER','AUDITOR') or
(p_verified_aal = 'aal2' and sess.aal::text = 'aal2' and exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.factor_type::text = 'totp' and f.status::text = 'verified')))
$fn$;
revoke all on function pos.resolve_active_membership(uuid,uuid,text,text,text) from public,anon,authenticated,service_role;
comment on function pos.resolve_active_membership(uuid,uuid,text,text,text) is 'Private authorization primitive. Caller must first cryptographically verify Supabase access token, issuer, expiry and audience, and bind user_id/session_id/aal from the same token. Never accept these parameters from untrusted request fields. No runtime grants until integration review.';
create function pbos.resolve_active_membership(p_user_id uuid, p_session_id uuid, p_org text, p_outlet text, p_verified_aal text)
returns text language sql stable security invoker set search_path = '' as $fn$
select m.role
from pbos.auth_memberships m
join auth.users u on u.id = m.user_id
join auth.sessions sess on sess.user_id = u.id and sess.id = p_session_id
where m.user_id = p_user_id and m.organization_id = p_org and m.outlet_id = p_outlet
and m.status = 'active'
and u.email_confirmed_at is not null and u.deleted_at is null and u.is_anonymous is false
and (u.banned_until is null or u.banned_until <= now())
and (sess.not_after is null or sess.not_after > now())
and p_verified_aal in ('aal1','aal2')
and (m.role not in ('OWNER','MANAGER','OPERATOR') or
(p_verified_aal = 'aal2' and sess.aal::text = 'aal2' and exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.factor_type::text = 'totp' and f.status::text = 'verified')))
$fn$;
revoke all on function pbos.resolve_active_membership(uuid,uuid,text,text,text) from public,anon,authenticated,service_role;
comment on function pbos.resolve_active_membership(uuid,uuid,text,text,text) is 'Private authorization primitive. Caller must first cryptographically verify Supabase access token, issuer, expiry and audience, and bind user_id/session_id/aal from the same token. Never accept these parameters from untrusted request fields. No runtime grants until integration review.';
