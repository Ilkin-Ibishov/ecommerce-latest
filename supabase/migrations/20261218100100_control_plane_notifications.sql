-- Control plane notifications in schema control_plane (old chain 003 and 008). Design note control-plane-schema.
-- Deny by default: RLS on, no policies, only service_role. New objects only, so it applies to any database.

create table control_plane.platform_notifications (
  id            uuid primary key default gen_random_uuid(),
  type          text not null,
  scope         text not null check (scope in ('single','set','broadcast')),
  mandatory     boolean not null default false,
  multichannel  boolean not null default false,
  content       text not null,
  created_by    uuid references control_plane.platform_admins(user_id),
  created_at    timestamptz not null default now()
);

alter table control_plane.platform_notifications enable row level security;

create table control_plane.platform_notification_targets (
  notification_id uuid not null references control_plane.platform_notifications(id) on delete cascade,
  store_id        uuid not null references control_plane.stores(id) on delete cascade,
  primary key (notification_id, store_id)
);

create index pnt_store_idx on control_plane.platform_notification_targets (store_id);

alter table control_plane.platform_notification_targets enable row level security;

create table control_plane.platform_notification_reads (
  notification_id uuid not null references control_plane.platform_notifications(id) on delete cascade,
  store_id        uuid not null references control_plane.stores(id) on delete cascade,
  read_at         timestamptz not null default now(),
  primary key (notification_id, store_id)
);

alter table control_plane.platform_notification_reads enable row level security;

-- One row per channel attempt.
create table control_plane.notification_deliveries (
  id              uuid primary key default gen_random_uuid(),
  notification_id uuid not null references control_plane.platform_notifications(id) on delete cascade,
  store_id        uuid not null references control_plane.stores(id) on delete cascade,
  channel         text not null check (channel in ('in_app', 'email')),
  attempt_no      int not null default 1 check (attempt_no >= 1),
  outcome         text not null check (outcome in ('succeeded', 'failed')),
  error           text,
  attempted_at    timestamptz not null default now()
);

create index nd_notification_idx on control_plane.notification_deliveries (notification_id);
create index nd_store_idx on control_plane.notification_deliveries (store_id);

alter table control_plane.notification_deliveries enable row level security;

create table control_plane.notification_preferences (
  store_id  uuid not null references control_plane.stores(id) on delete cascade,
  type      text not null,
  channel   text not null check (channel in ('in_app', 'email')),
  enabled   boolean not null default true,
  primary key (store_id, type, channel)
);

alter table control_plane.notification_preferences enable row level security;

grant select, insert, update, delete on
  control_plane.platform_notifications,
  control_plane.platform_notification_targets,
  control_plane.platform_notification_reads,
  control_plane.notification_deliveries,
  control_plane.notification_preferences
to service_role;
