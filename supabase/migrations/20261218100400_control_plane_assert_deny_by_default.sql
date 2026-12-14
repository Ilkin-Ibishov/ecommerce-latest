-- Fails closed unless schema control_plane is deny by default (design note control-plane-schema; replaces the
-- old chain's 009_assert_deny_by_default.sql, which checked schema public of the separate project).
-- Creates nothing and changes nothing. It raises, aborting the apply, when:
--   1. a control_plane table has row level security disabled;
--   2. any RLS policy exists on schema control_plane;
--   3. anon, authenticated or store_api may use the schema or any of its tables.
-- The store's own tables keep their policies in schema public; this checks control_plane only.

do $$
declare
  bad int;
begin
  select count(*) into bad
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'control_plane'
    and c.relkind = 'r'
    and not c.relrowsecurity;
  if bad > 0 then
    raise exception 'control-plane deny-by-default violated: % control_plane table(s) without RLS enabled', bad;
  end if;

  select count(*) into bad
  from pg_policies
  where schemaname = 'control_plane';
  if bad > 0 then
    raise exception 'control-plane deny-by-default violated: % unexpected policy(ies) on schema control_plane', bad;
  end if;

  select count(*) into bad
  from pg_roles r
  where r.rolname in ('anon', 'authenticated', 'store_api')
    and has_schema_privilege(r.oid, 'control_plane', 'USAGE');
  if bad > 0 then
    raise exception 'control-plane deny-by-default violated: % client role(s) may use schema control_plane', bad;
  end if;

  select count(*) into bad
  from information_schema.role_table_grants g
  where g.table_schema = 'control_plane'
    and g.grantee in ('anon', 'authenticated', 'store_api', 'PUBLIC');
  if bad > 0 then
    raise exception 'control-plane deny-by-default violated: % client grant(s) on control_plane tables', bad;
  end if;
end $$;
