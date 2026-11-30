-- Schema security checks on the built database.
-- Verifies client definer grants, table RLS, view security invoker options,
-- stock_movements policies, and is_admin() role evaluation.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

-- 1. Client roles (anon or authenticated, by has_function_privilege) can execute
-- no SECURITY DEFINER function in public, except:
-- - is_admin(): RLS policies call it as the caller, so it needs auth.uid() and client EXECUTE.
-- - handle_new_user(): trigger function on auth.users, which PostgREST cannot call.
-- - trg_capture_stocktake_line_snapshot(): trigger function on stocktake_lines, which PostgREST cannot call.
select is_empty(
  $$
  SELECT
    regexp_replace(p.oid::regprocedure::text, '^public\.', '') AS signature,
    has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
    has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prosecdef
    AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))
    AND regexp_replace(p.oid::regprocedure::text, '^public\.', '') NOT IN (
      'is_admin()',
      'handle_new_user()',
      'trg_capture_stocktake_line_snapshot()'
    )
  $$,
  'client roles cannot execute any public SECURITY DEFINER function except the three allowed'
);

-- 2. Every ordinary or partitioned table in public has RLS enabled.
select is_empty(
  $$
  SELECT c.relname
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND NOT c.relrowsecurity
  $$,
  'every ordinary or partitioned table in public has RLS enabled'
);

-- 3. Every view or materialized view in public with client SELECT has security_invoker enabled.
-- Exception: product_variant_public_availability (M2c: 20261104185000 / 20261105200000) is intentionally
-- a security-definer view owned by postgres exposing only variant_id, product_id, available_quantity
-- so shoppers can read availability without accessing underlying tables or sensitive deficit/reserved quantities.
select is_empty(
  $$
  SELECT c.relname
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('v', 'm')
    AND (has_any_column_privilege('anon', c.oid, 'SELECT') OR has_any_column_privilege('authenticated', c.oid, 'SELECT'))
    AND NOT (coalesce(c.reloptions, '{}') && ARRAY['security_invoker=true', 'security_invoker=on'])
    AND c.relname != 'product_variant_public_availability'
  $$,
  'every public view with client SELECT has security_invoker except product_variant_public_availability'
);

-- 4. No policy on public.stock_movements applies to anything but SELECT.
select is_empty(
  $$
  SELECT pol.polname, pol.polcmd
  FROM pg_policy pol
  JOIN pg_class c ON c.oid = pol.polrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname = 'stock_movements'
    AND pol.polcmd != 'r'
  $$,
  'no policy on public.stock_movements applies to anything but SELECT'
);

-- 5. public.is_admin() returns false for a signed-in customer and for anon with no claims, and true for an admin.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin@example.invalid'),
  ('00000000-0000-4000-8000-0000000000a2', 'customer@example.invalid');

set local session_replication_role = replica;
update public.users set role = 'admin' where id = '00000000-0000-4000-8000-0000000000a1';
set local session_replication_role = origin;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}';
select is(public.is_admin(), false, 'is_admin() returns false for a signed-in customer');

set local role anon;
reset request.jwt.claims;
select is(public.is_admin(), false, 'is_admin() returns false for anon with no claims');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
select is(public.is_admin(), true, 'is_admin() returns true for an admin');

reset role;
reset request.jwt.claims;

select * from finish();
rollback;
