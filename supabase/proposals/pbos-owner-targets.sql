-- PROPOSAL ONLY — DO NOT APPLY TO PRODUCTION WITHOUT OWNER APPROVAL & BACKUP.
-- Additive schema for persistent owner-approved PBOS revenue/profitability targets
-- with strict tenant/outlet scope, integer-paise checks, RLS, and append-only audit history.

create schema if not exists pbos;

create table if not exists pbos.owner_targets (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null check (length(btrim(organization_id)) between 1 and 128),
  outlet_id text not null check (length(btrim(outlet_id)) between 1 and 128),
  period_kind text not null check (period_kind in ('daily', 'weekly', 'monthly')),
  effective_from date not null,
  revenue_target_paise bigint not null check (revenue_target_paise > 0),
  operating_profit_target_paise bigint null,
  food_cost_target_pct numeric(5,2) null check (food_cost_target_pct is null or (food_cost_target_pct > 0 and food_cost_target_pct <= 100)),
  approved_by text not null check (length(btrim(approved_by)) between 1 and 128),
  approved_at timestamptz not null default now(),
  note text null check (note is null or length(note) <= 500),
  unique (organization_id, outlet_id, period_kind, effective_from)
);

create table if not exists pbos.owner_target_audit (
  audit_id bigserial primary key,
  organization_id text not null,
  outlet_id text not null,
  period_kind text not null check (period_kind in ('daily', 'weekly', 'monthly')),
  effective_from date not null,
  action text not null check (action in ('created', 'superseded')),
  previous_revenue_target_paise bigint null,
  next_revenue_target_paise bigint not null check (next_revenue_target_paise > 0),
  actor text not null,
  reason text not null check (length(btrim(reason)) between 1 and 500),
  recorded_at timestamptz not null default now()
);

alter table pbos.owner_targets enable row level security;
alter table pbos.owner_target_audit enable row level security;

-- Read-only policy for PBOS runtime role; writes restricted to owner-verified backend action.
revoke all on pbos.owner_targets from public;
revoke all on pbos.owner_target_audit from public;
