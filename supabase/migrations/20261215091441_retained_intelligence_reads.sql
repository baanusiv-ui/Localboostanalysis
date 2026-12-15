alter table pbos.intelligence_documents drop constraint intelligence_documents_collection_check;
alter table pbos.intelligence_documents add constraint intelligence_documents_collection_check
 check(collection in ('pbosGrowthAudits','pbosCompetitorSnapshots','pbosSentimentInsights','pbosSeoGeoReports','pbosAnalytics','pbosGrowthAlerts','pbosGrowthRecommendations','pbosMarketingMetrics','pbosReviews','pbosIntegrationStatus','pbosContentCalendar'));
grant select on pbos.intelligence_documents to paanagam_pbos_runtime;
create policy retained_outlet_read on pbos.intelligence_documents for select to paanagam_pbos_runtime
 using (organization_id='paanagam' and outlet_id='branch_valayapatty');
create table pbos.section_access (
 organization_id text not null, outlet_id text not null, actor uuid not null,
 section text not null check(length(section) between 1 and 64),
 accessed_at timestamptz not null default clock_timestamp()
);
alter table pbos.section_access enable row level security;
alter table pbos.section_access force row level security;
revoke all on pbos.section_access from public,anon,authenticated,service_role;
grant insert(organization_id,outlet_id,actor,section) on pbos.section_access to paanagam_pbos_runtime;
create policy record_read on pbos.section_access for insert to paanagam_pbos_runtime
 with check (organization_id='paanagam' and outlet_id='branch_valayapatty');
