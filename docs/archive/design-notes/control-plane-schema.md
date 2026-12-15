# Control plane in schema `control_plane`

Decided 2026-12-14: Ilkin said "Köçür" to moving the control plane into the store project, so test and production
fit the Supabase free plan's two projects. Built by Claude.

## Before and after
- **Before:** a separate Supabase project with its own chain (`supabase/archive/control-plane/`, 10 migrations,
  16 tables in `public`). It was never created on the hosted side, so the test setup ran with no control plane and
  store sign-up stopped at "provisioning". Its SQL was applied by hand (#137).
- **After:** the same 16 tables live in schema `control_plane` of each store project, made by ordinary migrations in
  `supabase/migrations/` (`20261218100000` to `20261218100400`). Host Migrate applies them on merge, like every
  other migration. The old chain is archived, never applied again.

## Why a schema, not `public`
`stores`, `audit_log` and `set_updated_at` exist in both. A schema keeps every name, keeps the generated types
(`ControlPlaneDatabase`, now keyed `control_plane`) and keeps the control plane movable to its own project later by
env alone.

## Access
- Only `service_role` may use the schema and its tables. `anon`, `authenticated` and `store_api` have no USAGE, so
  PostgREST answers 42501 before any table is looked at. RLS is on for every table and no table has a policy.
- `20261218100400_control_plane_assert_deny_by_default.sql` fails the migration if a table lacks RLS, a policy exists,
  or a browser role holds USAGE or a table grant. The launch preflight checks the same on a live database.
- The API reaches it with the service key and `db: { schema: 'control_plane' }`
  (`artifacts/api-server/src/lib/control-plane-supabase.ts`, the platform auth route and `requireSuperAdmin`).
- PostgREST must expose the schema: locally in `supabase/config.jsonc`; hosted, the owner adds it under
  Settings > Data API > Exposed schemas. Exposed does not mean readable: the grants above still apply.

## Env
`CONTROL_PLANE_SUPABASE_URL`/`_SERVICE_KEY` and `VITE_CONTROL_PLANE_SUPABASE_URL`/`_ANON_KEY` stay, set to the same
values as the store vars. No fallback to the store vars: an unset control plane keeps meaning "not configured",
as the code has handled since S15.

## Platform admin login
- The platform browser client keeps its session in its own cookie, `sb-platform-auth-token`, because the store client
  uses the default name for the same project and the two sessions would overwrite each other.
- `public.handle_new_user` gives every new Auth user a shopper row in the default store. Adding an account to
  `control_plane.platform_admins` removes that row (trigger `trg_platform_admins_detach`) and refuses an account that
  works in a shop (role other than customer) or has shop history as a customer. So the admin uses an email no shop
  uses. pgTAP: `supabase/tests/control_plane_schema.test.sql`.

## Applies to
An empty database and one holding rows: the schema is new, so no existing row is read or changed. Backups now dump
`control_plane` with the rest (`db-backup.yml`).
