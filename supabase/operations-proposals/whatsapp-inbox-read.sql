-- Candidate proposal only. Review and test before any deployment or DDL.
-- Extends existing PBOS inbox access only; no new tables/roles, data changes,
-- POS access, outbound privileges or modification of the append-only ledger.
begin;
grant select(organization_id,outlet_id,event_id,body,received_at) on pbos.whatsapp_inbox to paanagam_pbos_runtime;
create policy inbox_owner_scoped_read on pbos.whatsapp_inbox for select to paanagam_pbos_runtime
 using(organization_id='paanagam' and outlet_id='branch_valayapatty' and exists(
  select 1 from pbos.whatsapp_binding b where b.organization_id=whatsapp_inbox.organization_id and b.outlet_id=whatsapp_inbox.outlet_id
  and b.enabled and b.legacy_org::text=body#>>'{binding,organisationId}' and b.restaurant_id::text=body#>>'{binding,restaurantId}'
  and b.phone=body#>>'{binding,phoneNumberId}' and b.waba=body#>>'{binding,wabaId}'));
commit;
