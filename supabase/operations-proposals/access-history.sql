-- Proposal only. Requires separate approval. No actor identities exposed.
grant select(organization_id,outlet_id,section,accessed_at) on pbos.section_access to paanagam_pbos_runtime;
create policy opening_access_history on pbos.section_access for select to paanagam_pbos_runtime
 using(organization_id='paanagam' and outlet_id='branch_valayapatty');
