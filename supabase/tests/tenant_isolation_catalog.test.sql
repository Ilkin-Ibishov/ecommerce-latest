-- T2: a new table cannot be added without store isolation (design note multi-tenancy-t2 §3, §7, §8).
-- Platform tables are service-only on purpose. The RBAC catalog (permissions, role_templates,
-- role_template_permissions; #537, rbac-v1.md §6.1) is global and read-only, so it has no store_id.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

create temp table t2_tables on commit drop as
select c.oid, c.relname::text as relname
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p');

select is_empty(
  $$select relname from t2_tables
    where relname not in ('stores', 'permissions', 'role_templates', 'role_template_permissions')
      and not exists (select 1 from pg_attribute a where a.attrelid = t2_tables.oid and a.attname = 'store_id' and not a.attisdropped and a.attnotnull)$$,
  'every public table except stores has store_id NOT NULL');

select is_empty(
  $$select relname from t2_tables
    where relname not in ('stores', 'store_counters', 'store_domains', 'store_signups',
                          'permissions', 'role_templates', 'role_template_permissions')
      and (has_table_privilege('anon', oid, 'SELECT') or has_table_privilege('authenticated', oid, 'SELECT')
           or has_table_privilege('store_api', oid, 'SELECT'))
      and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t2_tables.relname
                      and p.policyname = 'store_isolation' and p.permissive = 'RESTRICTIVE')$$,
  'every client-reachable tenant table has the restrictive store_isolation policy');

select is_empty(
  $$select relname from t2_tables
    where relname not in ('stores', 'store_counters', 'store_domains', 'store_signups',
                          'permissions', 'role_templates', 'role_template_permissions')
      and (has_table_privilege('anon', oid, 'SELECT') or has_table_privilege('authenticated', oid, 'SELECT')
           or has_table_privilege('store_api', oid, 'SELECT'))
      and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t2_tables.relname
                      and p.policyname = 'store_api_scope' and p.permissive = 'PERMISSIVE' and 'store_api' = any (p.roles))$$,
  'every client-reachable tenant table has the store_api_scope policy');

select is_empty(
  $$select relname from t2_tables
    where relname not in ('stores', 'store_counters', 'store_domains', 'store_signups',
                          'permissions', 'role_templates', 'role_template_permissions')
      and not exists (select 1 from pg_trigger g where g.tgrelid = t2_tables.oid and g.tgname = 'trg_' || t2_tables.relname || '_store_api_guard')$$,
  'every tenant table has the store_api write guard trigger');

select is_empty(
  $$select c.relname from t2_tables t join pg_class c on c.oid = t.oid where not c.relrowsecurity$$,
  'RLS is enabled on every public table');

select is_empty(
  $$select t.relname from t2_tables t
    where t.relname in ('stores', 'store_counters', 'store_domains', 'store_signups')
      and (has_table_privilege('anon', t.oid, 'SELECT') or has_table_privilege('authenticated', t.oid, 'SELECT')
           or has_table_privilege('store_api', t.oid, 'SELECT'))$$,
  'platform tables are not readable by anon, authenticated or store_api');

select * from finish();
rollback;
