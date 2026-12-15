create table pos.auth_memberships (
user_id uuid not null references auth.users(id) on delete restrict,
organization_id text not null check (length(btrim(organization_id)) between 1 and 128),
outlet_id text not null check (length(btrim(outlet_id)) between 1 and 128),
role text not null check (role in ('SUPER_ADMIN','OWNER','ADMIN','FRANCHISE_OWNER','BRANCH_MANAGER','ACCOUNTANT','INVENTORY_MANAGER','PURCHASE_MANAGER','MARKETING_MANAGER','CASHIER','KITCHEN_STAFF','HOUSEKEEPING_STAFF','MAINTENANCE_STAFF','AUDITOR','CUSTOMER')),
status text not null default 'pending' check(status in ('pending','active','revoked')),
approval_ref text,
approved_at timestamptz,
created_at timestamptz not null default now(),
primary key(user_id,organization_id,outlet_id),
check(status <> 'active' or (approval_ref is not null and length(btrim(approval_ref)) > 0 and approved_at is not null))
);
alter table pos.auth_memberships enable row level security;
alter table pos.auth_memberships force row level security;
revoke all on table pos.auth_memberships from public, anon, authenticated, service_role;
revoke all on schema pos from public, anon, authenticated, service_role;
create table pbos.auth_memberships (
user_id uuid not null references auth.users(id) on delete restrict,
organization_id text not null check (length(btrim(organization_id)) between 1 and 128),
outlet_id text not null check (length(btrim(outlet_id)) between 1 and 128),
role text not null check (role in ('OWNER','MANAGER','OPERATOR','VIEWER')),
status text not null default 'pending' check(status in ('pending','active','revoked')),
approval_ref text,
approved_at timestamptz,
created_at timestamptz not null default now(),
primary key(user_id,organization_id,outlet_id),
check(status <> 'active' or (approval_ref is not null and length(btrim(approval_ref)) > 0 and approved_at is not null))
);
alter table pbos.auth_memberships enable row level security;
alter table pbos.auth_memberships force row level security;
revoke all on table pbos.auth_memberships from public, anon, authenticated, service_role;
revoke all on schema pbos from public, anon, authenticated, service_role;
