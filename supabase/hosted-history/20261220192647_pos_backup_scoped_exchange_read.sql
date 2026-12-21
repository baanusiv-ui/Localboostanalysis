begin;
set local lock_timeout='3s';
do $$ begin if not exists(select 1 from pg_roles where rolname='paanagam_pos_backup' and rolcanlogin and not rolbypassrls and not rolsuper and not rolcreaterole and not rolcreatedb) then raise exception 'Unexpected backup role'; end if; if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='pos_pbos_exchange' and c.relname='candidate_snapshots' and c.relrowsecurity and c.relforcerowsecurity) then raise exception 'Expected exchange RLS not enabled'; end if; end $$;
grant usage on schema pos_pbos_exchange to paanagam_pos_backup;
grant select on table pos_pbos_exchange.candidate_snapshots to paanagam_pos_backup;
create policy pos_backup_exchange_read_v1 on pos_pbos_exchange.candidate_snapshots for select to paanagam_pos_backup using (organization_id='paanagam' and outlet_id='branch_valayapatty');
do $$ begin if has_table_privilege('paanagam_pos_backup','pos_pbos_exchange.candidate_snapshots','INSERT,UPDATE,DELETE,TRUNCATE') or has_schema_privilege('paanagam_pos_backup','pos_pbos_exchange','CREATE') then raise exception 'Unexpected backup write privileges'; end if; end $$;
commit;