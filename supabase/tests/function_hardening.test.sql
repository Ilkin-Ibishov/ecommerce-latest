-- Advisor hardening: pinned search_path and no client EXECUTE on definer trigger functions.
begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

select is_empty($$
  select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind = 'f'
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
    and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
$$, 'every public function pins search_path');

select is_empty($$
  select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef and p.prorettype in ('trigger'::regtype, 'event_trigger'::regtype)
    and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
$$, 'no client EXECUTE on definer trigger functions');

select is(has_function_privilege('authenticated', 'public.is_admin()', 'EXECUTE'), true, 'is_admin stays executable for RLS');

-- #537 (rbac-v1.md §7, Y1): the RBAC functions that take a user id are server only; the browser asks about itself.
select is_empty($$
  select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('has_permission', 'get_team_access', 'require_permission',
    'ensure_default_store_role', 'rbac_require_owner', 'rbac_member_permissions', 'rbac_assert_team_change',
    'create_store_role', 'save_store_role', 'delete_store_role', 'assign_store_role', 'change_team_member', 'set_user_role')
    and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
$$, 'no client EXECUTE on the RBAC functions that take a user id');

select * from finish();
rollback;
