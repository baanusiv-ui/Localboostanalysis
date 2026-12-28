-- Candidate proposal ONLY: append-only owner review evidence, never send permission.
-- Requires scoped inbox read proposal and operational acceptance before hosting.
begin;
create table pbos.whatsapp_inbox_review(
 organization_id text not null,outlet_id text not null,
 event_id text not null check(event_id ~ '^[a-f0-9]{64}$'),
 evidence_digest text not null check(evidence_digest ~ '^[a-f0-9]{64}$'),
 decision text not null check(decision in ('draft_reviewed','human_reviewed','opt_out_reviewed')),
 actor uuid not null,
 recorded_at timestamptz not null default clock_timestamp(),
 primary key(organization_id,outlet_id,event_id),
 foreign key(organization_id,outlet_id,event_id) references pbos.whatsapp_inbox(organization_id,outlet_id,event_id)
);
alter table pbos.whatsapp_inbox_review enable row level security;
alter table pbos.whatsapp_inbox_review force row level security;
revoke all on pbos.whatsapp_inbox_review from public,anon,authenticated,service_role;
grant select on pbos.whatsapp_inbox_review to paanagam_pbos_runtime;
grant insert(organization_id,outlet_id,event_id,evidence_digest,decision,actor) on pbos.whatsapp_inbox_review to paanagam_pbos_runtime;
create policy inbox_review_scoped_read on pbos.whatsapp_inbox_review for select to paanagam_pbos_runtime
 using(organization_id='paanagam' and outlet_id='branch_valayapatty' and exists(
  select 1 from pbos.whatsapp_inbox i where i.organization_id=whatsapp_inbox_review.organization_id and i.outlet_id=whatsapp_inbox_review.outlet_id
  and i.event_id=whatsapp_inbox_review.event_id and i.body->>'kind'='message'));
create policy inbox_review_scoped_append on pbos.whatsapp_inbox_review for insert to paanagam_pbos_runtime
 with check(organization_id='paanagam' and outlet_id='branch_valayapatty' and exists(
  select 1 from pbos.whatsapp_inbox i where i.organization_id=whatsapp_inbox_review.organization_id and i.outlet_id=whatsapp_inbox_review.outlet_id
  and i.event_id=whatsapp_inbox_review.event_id and i.body->>'kind'='message'));
comment on table pbos.whatsapp_inbox_review is 'Owner-reviewed evidence only; no consent, dispatch, approval for sending, or new customer record. Retention and deletion require separate approved maintenance.';
commit;
