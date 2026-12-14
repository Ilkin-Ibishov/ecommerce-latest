-- S16 launch preflight: read-only checks on a store database. Each query prints one line per
-- problem as "check | object". No output means the database passed. Run by preflight.mjs inside
-- a read-only transaction; it never writes.

-- 1. Row level security is on for every table in public and private.
select 'rls_off | ' || n.nspname || '.' || c.relname
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname in ('public', 'private') and c.relkind in ('r', 'p') and not c.relrowsecurity
order by 1;

-- 2. Every table with a store_id column has at least one policy.
select 'no_policy | ' || c.table_schema || '.' || c.table_name
from information_schema.columns c
join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
where c.table_schema in ('public', 'private') and c.column_name = 'store_id' and t.table_type = 'BASE TABLE'
  and not exists (select 1 from pg_policies p where p.schemaname = c.table_schema and p.tablename = c.table_name)
order by 1;

-- 3. The browser roles hold no table-wide rights they never need.
select 'forbidden_grant | ' || r.role || ' ' || p.priv || ' on ' || n.nspname || '.' || c.relname
from pg_class c join pg_namespace n on n.oid = c.relnamespace
cross join (values ('anon'), ('authenticated')) r(role)
cross join (values ('TRUNCATE'), ('TRIGGER'), ('REFERENCES'), ('MAINTAIN')) p(priv)
where n.nspname in ('public', 'private') and c.relkind in ('r', 'p', 'v', 'm')
  and has_table_privilege(r.role, c.oid, p.priv)
order by 1;

select 'forbidden_grant | ' || r.role || ' UPDATE on sequence ' || n.nspname || '.' || c.relname
from pg_class c join pg_namespace n on n.oid = c.relnamespace
cross join (values ('anon'), ('authenticated')) r(role)
where n.nspname in ('public', 'private') and c.relkind = 'S' and has_sequence_privilege(r.role, c.oid, 'UPDATE')
order by 1;

-- 4. SECURITY DEFINER functions the browser roles may call are exactly the reviewed ones (same list as
--    supabase/tests/s16_launch_gate.test.sql; change both together).
select 'unreviewed_definer | ' || n.nspname || '.' || p.proname
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where p.prosecdef and n.nspname in ('public', 'private')
  and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
  and n.nspname || '.' || p.proname not in (
    'public.current_store_id', 'public.is_admin', 'public.is_store_admin',
    'private.category_is_visible', 'private.public_variant_availability')
order by 1;

-- 5. Every view in public runs with the caller's rights (security_invoker), so RLS applies.
select 'view_not_invoker | public.' || c.relname
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'v'
  and not coalesce('security_invoker=true' = any(c.reloptions) or 'security_invoker=on' = any(c.reloptions), false)
order by 1;

-- 5b. The control plane (schema control_plane, design note control-plane-schema) is server-only: the browser
--     roles may not even look up the schema, and every table in it has row level security.
select 'control_plane_open | ' || r.role || ' has USAGE on schema control_plane'
from (values ('anon'), ('authenticated'), ('store_api')) r(role)
where exists (select 1 from pg_roles where rolname = r.role)
  and has_schema_privilege(r.role, 'control_plane', 'USAGE')
order by 1;

select 'rls_off | control_plane.' || c.relname
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'control_plane' and c.relkind in ('r', 'p') and not c.relrowsecurity
order by 1;

-- 6. The event trigger from the Supabase docs recipe is reported, not changed (see production-setup.md).
select 'note_event_trigger | ' || evtname || ' (owner ' || pg_get_userbyid(evtowner) || ')'
from pg_event_trigger where evtname = 'ensure_rls';

-- 7. Per-store sign-in users the server made carry their store in app_metadata; one without it can no longer sign
--    in (find_auth_user_id_by_email, S16). Counted, never listed, because the addresses hold phone numbers.
select 'auth_user_without_store | ' || count(*) || ' user(s)'
from auth.users u
where u.email like '%.%@phoneauth.internal'
  and coalesce(lower(u.raw_app_meta_data ->> 'store_id'), '') <> split_part(split_part(lower(u.email), '@', 1), '.', 2)
having count(*) > 0;
