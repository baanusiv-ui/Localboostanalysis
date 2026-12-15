create table pbos.intelligence_documents (
 organization_id text not null check(length(btrim(organization_id)) between 1 and 128),
 outlet_id text not null check(length(btrim(outlet_id)) between 1 and 128),
 collection text not null check(collection in ('pbosGrowthAudits','pbosCompetitorSnapshots','pbosSentimentInsights','pbosSeoGeoReports')),
 document_id text not null check(document_id ~ '^[A-Za-z0-9_.:-]{1,128}$'),
 body jsonb not null check(jsonb_typeof(body)='object'),
 updated_at timestamptz not null default now(),
 primary key(organization_id,outlet_id,collection,document_id)
);
alter table pbos.intelligence_documents enable row level security;
alter table pbos.intelligence_documents force row level security;
revoke all on pbos.intelligence_documents from public,anon,authenticated,service_role;
comment on table pbos.intelligence_documents is 'Candidate compatibility storage for four retained intelligence collections; not live. Runtime grants and scope migration require acceptance. No POS data or integration credentials.';
