-- Control plane plans, billing, impersonation and offboarding in schema control_plane (old chain 004 to 007).
-- Design note control-plane-schema. Deny by default: RLS on, no policies, only service_role.
-- New objects only, so it applies to any database; the one billing_config row is the control plane's default.

create table control_plane.subscription_plans (
  id                uuid primary key default gen_random_uuid(),
  name              text not null,
  name_normalized   text not null,
  price             numeric(12,2) not null check (price >= 0 and price <= 999999999.99),
  billing_interval  text not null check (billing_interval in ('monthly','yearly')),
  feature_flags     jsonb not null default '{}',
  quota_limits      jsonb not null default '{}',
  archived          boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create unique index plans_name_norm_uniq on control_plane.subscription_plans (name_normalized);

create trigger trg_plans_updated_at before update on control_plane.subscription_plans
  for each row execute function control_plane.set_updated_at();

alter table control_plane.subscription_plans enable row level security;

create table control_plane.invoices (
  id            uuid primary key default gen_random_uuid(),
  store_id      uuid not null references control_plane.stores(id) on delete cascade,
  plan_id       uuid not null references control_plane.subscription_plans(id),
  period_start  date not null,
  period_end    date not null,
  issue_date    date not null,
  due_date      date not null,
  amount        numeric(12,2) not null,
  status        text not null default 'open' check (status in ('open','paid','void')),
  paid_at       timestamptz,
  created_at    timestamptz not null default now(),
  unique (store_id, period_start, period_end)
);
alter table control_plane.invoices enable row level security;

create table control_plane.grace_periods (
  id            uuid primary key default gen_random_uuid(),
  store_id      uuid not null references control_plane.stores(id) on delete cascade,
  invoice_id    uuid not null references control_plane.invoices(id) on delete cascade,
  started_at    timestamptz not null,
  ends_at       timestamptz not null,
  resolved      boolean not null default false
);
alter table control_plane.grace_periods enable row level security;

create table control_plane.billing_config (
  id                int primary key default 1 check (id = 1),
  trial_days        int not null default 14 check (trial_days between 0 and 365),
  due_days          int not null default 14 check (due_days between 1 and 90),
  grace_period_days int not null default 7 check (grace_period_days between 0 and 365),
  currency          text not null default 'AZN'
);
alter table control_plane.billing_config enable row level security;
insert into control_plane.billing_config (id) values (1);

create table control_plane.impersonation_sessions (
  id              uuid primary key default gen_random_uuid(),
  super_admin_id  uuid not null references control_plane.platform_admins(user_id) on delete cascade,
  store_id        uuid not null references control_plane.stores(id) on delete cascade,
  started_at      timestamptz not null default now(),
  expires_at      timestamptz not null,
  ended_at        timestamptz,
  end_reason      text check (end_reason in ('manual', 'expired'))
);
alter table control_plane.impersonation_sessions enable row level security;

create table control_plane.store_offboarding (
  store_id          uuid primary key references control_plane.stores(id) on delete cascade,
  initiated_at      timestamptz not null default now(),
  retention_ends_at timestamptz not null,
  status_before     text not null,
  purged            boolean not null default false,
  purged_at         timestamptz,
  restored_at       timestamptz,
  teardown_recorded boolean not null default false,
  teardown_at       timestamptz
);
alter table control_plane.store_offboarding enable row level security;

grant select, insert, update, delete on
  control_plane.subscription_plans,
  control_plane.invoices,
  control_plane.grace_periods,
  control_plane.billing_config,
  control_plane.impersonation_sessions,
  control_plane.store_offboarding
to service_role;
