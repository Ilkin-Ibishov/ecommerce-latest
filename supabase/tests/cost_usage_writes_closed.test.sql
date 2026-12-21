-- FR-2.4 first batch (2026-12-20): browsers never write stocktake snapshots, resolutions, opening costs, receipt
-- costs or coupon usages through Supabase REST; only the API does (service_role with x-store-id, or store_api).
-- Admins keep direct reads. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

create temp table closed_tables (t text primary key) on commit drop;
insert into closed_tables values
  ('stocktake_line_snapshots'), ('stocktake_resolutions'), ('stocktake_opening_costs'), ('goods_receipt_costs'),
  ('goods_receipt_line_costs'), ('coupon_usages');

-- 1-2. No INSERT, UPDATE or DELETE for anon or authenticated on any of them.
select is(
  (select coalesce(array_agg(c.t || ':' || p.priv order by c.t, p.priv), '{}')
   from closed_tables c cross join (values ('INSERT'), ('UPDATE'), ('DELETE')) as p(priv)
   where has_table_privilege('anon', 'public.' || c.t, p.priv)),
  '{}'::text[], 'anon holds no write privilege on the 6 tables');
select is(
  (select coalesce(array_agg(c.t || ':' || p.priv order by c.t, p.priv), '{}')
   from closed_tables c cross join (values ('INSERT'), ('UPDATE'), ('DELETE')) as p(priv)
   where has_table_privilege('authenticated', 'public.' || c.t, p.priv)),
  '{}'::text[], 'authenticated holds no write privilege on the 6 tables');

-- 3. The API roles still write all of them.
select is(
  (select coalesce(array_agg(r.role || '/' || c.t || ':' || p.priv order by r.role, c.t, p.priv), '{}')
   from closed_tables c
   cross join (values ('INSERT'), ('UPDATE'), ('DELETE')) as p(priv)
   cross join (values ('store_api'), ('service_role')) as r(role)
   where not has_table_privilege(r.role, 'public.' || c.t, p.priv)),
  '{}'::text[], 'store_api and service_role keep INSERT, UPDATE and DELETE on the 6 tables');

-- 4-7. No admin write policy is left; each table has an "admin read" policy for SELECT that keeps the admin check.
select is(
  (select coalesce(array_agg(p.tablename || '.' || p.policyname order by p.tablename), '{}')
   from pg_policies p join closed_tables c on c.t = p.tablename
   where p.schemaname = 'public' and p.cmd <> 'SELECT'
     and 'store_api' <> all (p.roles) and 'service_role' <> all (p.roles) and p.permissive = 'PERMISSIVE'),
  '{}'::text[], 'no permissive write policy for browser roles remains on the 6 tables');
select is(
  (select coalesce(array_agg(c.t order by c.t), '{}')
   from closed_tables c
   where not exists (select 1 from pg_policies p
                     where p.schemaname = 'public' and p.tablename = c.t
                       and p.policyname like '%: admin read' and p.cmd = 'SELECT')),
  '{}'::text[], 'each of the 6 tables has an "admin read" policy for SELECT');
select is(
  (select coalesce(array_agg(p.tablename::text order by p.tablename), '{}')
   from pg_policies p join closed_tables c on c.t = p.tablename
   where p.schemaname = 'public' and p.policyname like '%: admin read'
     and p.qual !~ '(is_admin\(\)|u\.role = ''admin''::text)'),
  '{}'::text[], 'each "admin read" policy keeps the admin condition');
select is(
  (select coalesce(array_agg(p.tablename || ':' || array_to_string(p.roles, ',') order by p.tablename), '{}')
   from pg_policies p join closed_tables c on c.t = p.tablename
   where p.schemaname = 'public' and p.policyname like '%: admin read'),
  array['coupon_usages:public', 'goods_receipt_costs:authenticated', 'goods_receipt_line_costs:authenticated',
        'stocktake_line_snapshots:authenticated', 'stocktake_opening_costs:authenticated',
        'stocktake_resolutions:authenticated'],
  'each "admin read" policy keeps the roles it had');

-- Fixture: an admin user, written as the table owner.
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000015a1', 'fr24-admin@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000015a1';
set local session_replication_role = origin;

-- 8-14. An admin session still reads, but cannot write. The privilege check fails before any row is looked at.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000015a1","role":"authenticated"}';

select lives_ok(
  $$select count(*) from public.stocktake_line_snapshots$$, 'admin reads stocktake_line_snapshots');
select throws_ok(
  $$update public.stocktake_line_snapshots set snapshot_on_hand = snapshot_on_hand + 40$$,
  '42501', null, 'admin cannot change a stocktake snapshot directly');
select throws_ok(
  $$delete from public.stocktake_resolutions$$,
  '42501', null, 'admin cannot delete stocktake resolutions directly');
select throws_ok(
  $$delete from public.stocktake_opening_costs$$,
  '42501', null, 'admin cannot delete stocktake opening costs directly');
select throws_ok(
  $$delete from public.goods_receipt_costs$$,
  '42501', null, 'admin cannot delete receipt costs directly');
select throws_ok(
  $$delete from public.goods_receipt_line_costs$$,
  '42501', null, 'admin cannot delete receipt line costs directly');
select throws_ok(
  $$delete from public.coupon_usages$$,
  '42501', null, 'admin cannot delete coupon usages directly');

reset role;
reset request.jwt.claims;

select * from finish();
rollback;
