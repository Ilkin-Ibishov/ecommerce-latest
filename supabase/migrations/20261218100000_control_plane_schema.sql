-- Control plane in its own schema of the shared database (design note control-plane-schema).
-- The control plane used to need a Supabase project of its own (supabase/archive/control-plane). Its tables now
-- live in schema control_plane, so one project holds the store database and the control plane.
-- This file: the schema, its privileges and the core registry tables (old chain 001, 002 and 010).
-- Deny by default: RLS on every table, no policies, and no client role may use the schema.
-- Only service_role (the API's control-plane client) reads and writes it.
-- Applies to an empty database and to one with store rows: it creates new objects only.

create schema control_plane;

revoke all on schema control_plane from public, anon, authenticated;
grant usage on schema control_plane to service_role;

create function control_plane.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

revoke all on function control_plane.set_updated_at() from public, anon, authenticated;

-- Store registry. Platform status: onboarding, active, suspended, disabled.
create table control_plane.stores (
  id                        uuid primary key default gen_random_uuid(),
  name                      text not null,
  name_normalized           text not null,
  instance_url              text not null,
  metrics_endpoint_url      text not null,
  per_store_credential_hash text not null,
  owner_email               text not null,
  owner_name                text,
  locale                    text not null default 'az'
                              check (locale in ('az', 'ru', 'en')),
  platform_status           text not null default 'onboarding'
                              check (platform_status in ('onboarding', 'active', 'suspended', 'disabled')),
  subscription_status       text not null default 'trialing'
                              check (subscription_status in ('trialing', 'active', 'past_due', 'cancelled')),
  suspended_at              timestamptz,
  status_before_suspend     text,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  -- The store of the shared database this registry row stands for (old chain 010).
  shared_store_id           uuid
);

create unique index stores_name_norm_uniq on control_plane.stores (name_normalized);
create unique index stores_shared_store_id_uniq on control_plane.stores (shared_store_id);

create trigger trg_stores_updated_at
  before update on control_plane.stores
  for each row execute function control_plane.set_updated_at();

alter table control_plane.stores enable row level security;

-- Platform admins (user_id is an auth.users id of this project).
create table control_plane.platform_admins (
  user_id     uuid primary key,
  mfa_enabled boolean not null default false,
  created_at  timestamptz not null default now()
);

alter table control_plane.platform_admins enable row level security;

-- Platform sessions: 8 h lifetime and 15 min idle, enforced by the API.
create table control_plane.control_plane_sessions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references control_plane.platform_admins(user_id) on delete cascade,
  mfa_verified boolean not null default false,
  started_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  ended_at     timestamptz,
  end_reason   text
);

alter table control_plane.control_plane_sessions enable row level security;

-- Platform audit trail. Not the store audit_log (public.audit_log).
create table control_plane.audit_log (
  id         uuid primary key default gen_random_uuid(),
  actor_id   uuid,
  action     text not null,
  entity     text not null,
  entity_id  uuid,
  changes    jsonb not null default '{}',
  scope      text not null default 'platform'
               check (scope in ('platform')),
  store_id   uuid references control_plane.stores(id),
  created_at timestamptz not null default now()
);

create index audit_log_created_idx on control_plane.audit_log (created_at desc);
create index audit_log_store_idx on control_plane.audit_log (store_id, created_at desc);

alter table control_plane.audit_log enable row level security;

-- Cached aggregate numbers per store, never raw records.
create table control_plane.store_metrics_cache (
  store_id      uuid primary key references control_plane.stores(id) on delete cascade,
  order_count   integer,
  revenue_total numeric(12,2),
  traffic_count bigint,
  quota_usage   jsonb not null default '{}',
  available     boolean not null default true,
  fetched_at    timestamptz
);

alter table control_plane.store_metrics_cache enable row level security;

grant select, insert, update, delete on all tables in schema control_plane to service_role;
