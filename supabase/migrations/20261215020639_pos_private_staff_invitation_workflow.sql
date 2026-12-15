create table pos.staff_invitations (
 invitation_id uuid primary key,
 organization_id text not null,
 outlet_id text not null,
 email text not null check(email=lower(btrim(email)) and length(email) between 3 and 254),
 display_name text not null check(length(btrim(display_name)) between 1 and 100),
 role text not null check(role in ('BRANCH_MANAGER','CASHIER','KITCHEN_STAFF','ACCOUNTANT','INVENTORY_MANAGER','PURCHASE_MANAGER','MARKETING_MANAGER','HOUSEKEEPING_STAFF','MAINTENANCE_STAFF','AUDITOR')),
 requested_by uuid not null references auth.users(id) on delete restrict,
 state text not null default 'reserved' check(state in ('reserved','invited','needs_review','activated','revoked')),
 invited_user_id uuid references auth.users(id) on delete restrict,
 approved_by uuid references auth.users(id) on delete restrict,
 approved_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 foreign key(organization_id,outlet_id) references pos.opening_scope(organization_id,outlet_id) on delete restrict,
 unique(organization_id,outlet_id,email),
 check(state not in ('invited','activated') or invited_user_id is not null),
 check(state <> 'activated' or (approved_by is not null and approved_at is not null))
);
alter table pos.staff_invitations enable row level security;
alter table pos.staff_invitations force row level security;
revoke all on pos.staff_invitations from public,anon,authenticated,service_role;
comment on table pos.staff_invitations is 'POS-only staff invitation reservation and audit. No client grants, automatic retries, or elevated role creation. Provider invitation requires verified privileged actor and separate membership activation.';
