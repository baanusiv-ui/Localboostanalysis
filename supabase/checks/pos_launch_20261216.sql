-- Read-only comparison for dmazzhiyljwxwthkzsuv. Run as database administrator.
-- Expected through 20261217011248. Investigate differences before recording any version.
-- POS source 01e9f2d, supabase-runtime/{staff,staff_role_mfa_upgrade,finance,purchasing}.sql.
-- Never replay staff.sql over an existing installation. Check the broker and
-- invitation columns first. The guarded MFA upgrade depends on staff objects.
-- Object presence alone does not establish definition parity or acceptance.
begin read only;
with expected(version) as (values
  ('20261215004425'),
  ('20261215005029'),
  ('20261215005151'),
  ('20261215010147'),
  ('20261215011457'),
  ('20261215014939'),
  ('20261215015349'),
  ('20261215020039'),
  ('20261215020639'),
  ('20261215021919'),
  ('20261215022205'),
  ('20261215022436'),
  ('20261215023247'),
  ('20261215031050'),
  ('20261215083447'),
  ('20261215091432'),
  ('20261215091441'),
  ('20261215120500'),
  ('20261215120819'),
  ('20261215164912'),
  ('20261216070028'),
  ('20261216234202'),
  ('20261217011248')
)
select coalesce(e.version,h.version) as version,
 case when e.version is null then 'host only' else 'repository only' end as discrepancy
from expected e full join supabase_migrations.schema_migrations h using(version)
where e.version is null or h.version is null order by 1;

select t.name, c.oid is not null as present, c.relrowsecurity as rls,
 has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') as anon_access,
 has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') as authenticated_access
from (values ('staff_invitations'),('staff_events'),('finance_entries'),
 ('finance_attachments'),('finance_audit'),('checkout_candidate_documents')) t(name)
left join pg_class c on c.relname=t.name and c.relnamespace=to_regnamespace('pos');

select column_name from information_schema.columns where table_schema='pos'
 and table_name='staff_invitations' and column_name in
 ('invite_hash','expires_at','claimed_at','accepted_at','sessions_after') order by 1;

select n.nspname, p.proname, oidvectortypes(p.proargtypes) as args,
 md5(p.prosrc) as body_fingerprint, p.prosecdef,
 has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
 has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,
 has_function_privilege('paanagam_pos_runtime',p.oid,'EXECUTE') as pos_execute,
 case when p.proname='resolve_active_membership'
 then position('INVENTORY_MANAGER' in p.prosrc)>0 end as mentions_inventory_manager
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname in ('pos','pbos','public') and p.proname in
 ('resolve_active_membership','staff_broker_v1','pos_claim_staff_invite_v1',
 'finance_command_v1','append_purchase_v1','verify_opening_owner')
order by 1,2,3;
rollback;
