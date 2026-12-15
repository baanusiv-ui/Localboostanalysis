create table pos.migration_snapshots (
 snapshot_id uuid primary key,
 source_project text not null check(source_project='cryptic-form-279508'),
 source_database text not null check(source_database='ai-studio-fe1fa3f9-6c42-491a-9794-17c6c0726ae3'),
 source_read_time text not null check(length(source_read_time)>0),
 expected_count bigint not null check(expected_count>=0),
 manifest_sha256 text not null check(manifest_sha256 ~ '^[0-9a-f]{64}$'),
 review_reference text not null check(length(btrim(review_reference))>0),
 created_at timestamptz not null default now()
);
create table pos.migration_documents (
 snapshot_id uuid not null references pos.migration_snapshots(snapshot_id) on delete restrict,
 document_path text not null check(document_path ~ '^projects/cryptic-form-279508/databases/ai-studio-fe1fa3f9-6c42-491a-9794-17c6c0726ae3/documents/[^/]+/[^/]+(/[^/]+/[^/]+)*$'),
 source_update_time text not null check(length(source_update_time)>0),
 typed_fields jsonb not null check(jsonb_typeof(typed_fields)='object'),
 content_sha256 text not null check(content_sha256 ~ '^[0-9a-f]{64}$'),
 primary key(snapshot_id,document_path)
);
alter table pos.migration_snapshots enable row level security;
alter table pos.migration_snapshots force row level security;
alter table pos.migration_documents enable row level security;
alter table pos.migration_documents force row level security;
revoke all on pos.migration_snapshots,pos.migration_documents from public,anon,authenticated,service_role;
comment on table pos.migration_documents is 'Private reviewed typed Firestore snapshot staging only. Not an authoritative application table. Do not import credentials, auth password hashes, or unreviewed personal data. Verify manifest before relational conversion.';
create table pbos.migration_snapshots (
 snapshot_id uuid primary key,
 source_project text not null check(source_project='gen-lang-client-0958063085'),
 source_database text not null check(source_database='ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7'),
 source_read_time text not null check(length(source_read_time)>0),
 expected_count bigint not null check(expected_count>=0),
 manifest_sha256 text not null check(manifest_sha256 ~ '^[0-9a-f]{64}$'),
 review_reference text not null check(length(btrim(review_reference))>0),
 created_at timestamptz not null default now()
);
create table pbos.migration_documents (
 snapshot_id uuid not null references pbos.migration_snapshots(snapshot_id) on delete restrict,
 document_path text not null check(document_path ~ '^projects/gen-lang-client-0958063085/databases/ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7/documents/[^/]+/[^/]+(/[^/]+/[^/]+)*$'),
 source_update_time text not null check(length(source_update_time)>0),
 typed_fields jsonb not null check(jsonb_typeof(typed_fields)='object'),
 content_sha256 text not null check(content_sha256 ~ '^[0-9a-f]{64}$'),
 primary key(snapshot_id,document_path)
);
alter table pbos.migration_snapshots enable row level security;
alter table pbos.migration_snapshots force row level security;
alter table pbos.migration_documents enable row level security;
alter table pbos.migration_documents force row level security;
revoke all on pbos.migration_snapshots,pbos.migration_documents from public,anon,authenticated,service_role;
comment on table pbos.migration_documents is 'Private reviewed typed Firestore snapshot staging only. Not an authoritative application table. Do not import credentials, auth password hashes, or unreviewed personal data. Verify manifest before relational conversion.';
