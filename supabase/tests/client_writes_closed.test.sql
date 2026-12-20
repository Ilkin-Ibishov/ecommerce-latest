-- TR-1 / TR-2 (2026-12-19): browsers never write these 13 tables through Supabase REST; only the API does
-- (service_role with x-store-id, or store_api). Admins keep direct reads, which the admin panel uses.
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

create temp table closed_tables (t text primary key) on commit drop;
insert into closed_tables values
  ('pages'), ('page_translations'), ('orders'), ('order_items'), ('order_admin_notes'), ('coupons'), ('banners'),
  ('comments'), ('reservations'), ('goods_receipts'), ('goods_receipt_lines'), ('stocktakes'), ('stocktake_lines');

-- 1-2. No INSERT, UPDATE or DELETE for anon or authenticated on any of them.
select is(
  (select coalesce(array_agg(c.t || ':' || p.priv order by c.t, p.priv), '{}')
   from closed_tables c cross join (values ('INSERT'), ('UPDATE'), ('DELETE')) as p(priv)
   where has_table_privilege('anon', 'public.' || c.t, p.priv)),
  '{}'::text[], 'anon holds no write privilege on the 13 tables');
select is(
  (select coalesce(array_agg(c.t || ':' || p.priv order by c.t, p.priv), '{}')
   from closed_tables c cross join (values ('INSERT'), ('UPDATE'), ('DELETE')) as p(priv)
   where has_table_privilege('authenticated', 'public.' || c.t, p.priv)),
  '{}'::text[], 'authenticated holds no write privilege on the 13 tables');

-- 3. The API role still writes all of them.
select is(
  (select coalesce(array_agg(c.t || ':' || p.priv order by c.t, p.priv), '{}')
   from closed_tables c cross join (values ('INSERT'), ('UPDATE'), ('DELETE')) as p(priv)
   where not has_table_privilege('store_api', 'public.' || c.t, p.priv)),
  '{}'::text[], 'store_api keeps INSERT, UPDATE and DELETE on the 13 tables');

-- 4-6. No "admin all" policy is left, and each table has an "admin read" policy for SELECT only.
select is(
  (select coalesce(array_agg(p.tablename::text order by p.tablename), '{}')
   from pg_policies p join closed_tables c on c.t = p.tablename
   where p.schemaname = 'public' and p.policyname like '%: admin all'),
  '{}'::text[], 'no "admin all" policy remains on the 13 tables');
select is(
  (select coalesce(array_agg(c.t order by c.t), '{}')
   from closed_tables c
   where not exists (select 1 from pg_policies p
                     where p.schemaname = 'public' and p.tablename = c.t
                       and p.policyname like '%: admin read' and p.cmd = 'SELECT')),
  '{}'::text[], 'each of the 13 tables has an "admin read" policy for SELECT');
select is(
  (select coalesce(array_agg(p.tablename::text order by p.tablename), '{}')
   from pg_policies p join closed_tables c on c.t = p.tablename
   where p.schemaname = 'public' and p.policyname like '%: admin read'
     and p.qual !~ '(is_admin\(\)|u\.role = ''admin''::text)'),
  '{}'::text[], 'each "admin read" policy keeps the admin condition');

-- Fixtures, written as the table owner.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000014a1', 'tr2-admin@example.invalid'),
  ('00000000-0000-4000-8000-0000000014a2', 'tr2-customer@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000014a1';
set local session_replication_role = origin;

insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn)
values ('00000000-0000-4000-8000-0000000014b1', '00000000-0000-4000-8000-0000000014a2', 'Customer', '+994501111114',
        'Baku', 100.00, 100.00);
insert into public.banners (id, title) values ('00000000-0000-4000-8000-0000000014c1', 'tr2-banner');

-- 7-11. An admin session reads, but cannot change an order total, insert an order or delete a banner.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000014a1","role":"authenticated"}';

select is((select count(*) from public.orders where id = '00000000-0000-4000-8000-0000000014b1'), 1::bigint,
  'admin reads the order');
select is((select count(*) from public.banners where id = '00000000-0000-4000-8000-0000000014c1'), 1::bigint,
  'admin reads the banner');
select throws_ok(
  $$update public.orders set total_azn = 1 where id = '00000000-0000-4000-8000-0000000014b1'$$,
  '42501', null, 'admin cannot change an order total directly');
select throws_ok(
  $$insert into public.orders (user_id, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn)
    values ('00000000-0000-4000-8000-0000000014a2', 'X', '+994501111115', 'Baku', 1, 1)$$,
  '42501', null, 'admin cannot insert an order directly');
select throws_ok(
  $$delete from public.banners where id = '00000000-0000-4000-8000-0000000014c1'$$,
  '42501', null, 'admin cannot delete a banner directly');

-- 12-13. The API role changes the same rows for its own store.
reset role;
set local role store_api;
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';

select lives_ok(
  $$update public.banners set title = 'tr2-banner-api' where id = '00000000-0000-4000-8000-0000000014c1'$$,
  'store_api updates the banner');
reset role;
reset request.jwt.claims;
select is((select title from public.banners where id = '00000000-0000-4000-8000-0000000014c1'), 'tr2-banner-api',
  'the store_api update landed');

select * from finish();
rollback;
