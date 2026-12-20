-- TR-1 / TR-2 (2026-12-19) and #540 F4 (rbac-v1 §9.4, S34): browsers never write these 26 tables through Supabase
-- REST; only the API does (service_role with x-store-id, or store_api). The first 13 (TR-2) keep an "admin read"
-- policy, which the admin panel uses; the 13 catalog and stock tables of F4 keep their public or team read
-- policies and have no browser write policy left. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

create temp table closed_tables (t text primary key, batch text not null) on commit drop;
insert into closed_tables values
  ('pages', 'tr2'), ('page_translations', 'tr2'), ('orders', 'tr2'), ('order_items', 'tr2'),
  ('order_admin_notes', 'tr2'), ('coupons', 'tr2'), ('banners', 'tr2'), ('comments', 'tr2'),
  ('reservations', 'tr2'), ('goods_receipts', 'tr2'), ('goods_receipt_lines', 'tr2'), ('stocktakes', 'tr2'),
  ('stocktake_lines', 'tr2'),
  ('suppliers', 'f4'), ('variant_barcodes', 'f4'), ('product_option_types', 'f4'), ('product_option_values', 'f4'),
  ('variant_option_values', 'f4'), ('categories', 'f4'), ('category_translations', 'f4'),
  ('product_categories', 'f4'), ('product_images', 'f4'), ('product_specs', 'f4'), ('product_translations', 'f4'),
  ('product_variants', 'f4'), ('products', 'f4');

select is((select count(*) from closed_tables), 26::bigint, 'the list holds the 26 tables');

-- 2-3. No INSERT, UPDATE or DELETE for anon or authenticated on any of them.
select is(
  (select coalesce(array_agg(c.t || ':' || p.priv order by c.t, p.priv), '{}')
   from closed_tables c cross join (values ('INSERT'), ('UPDATE'), ('DELETE')) as p(priv)
   where has_table_privilege('anon', 'public.' || c.t, p.priv)),
  '{}'::text[], 'anon holds no write privilege on the 26 tables');
select is(
  (select coalesce(array_agg(c.t || ':' || p.priv order by c.t, p.priv), '{}')
   from closed_tables c cross join (values ('INSERT'), ('UPDATE'), ('DELETE')) as p(priv)
   where has_table_privilege('authenticated', 'public.' || c.t, p.priv)),
  '{}'::text[], 'authenticated holds no write privilege on the 26 tables');

-- 4. The API role still writes all of them.
select is(
  (select coalesce(array_agg(c.t || ':' || p.priv order by c.t, p.priv), '{}')
   from closed_tables c cross join (values ('INSERT'), ('UPDATE'), ('DELETE')) as p(priv)
   where not has_table_privilege('store_api', 'public.' || c.t, p.priv)),
  '{}'::text[], 'store_api keeps INSERT, UPDATE and DELETE on the 26 tables');

-- 5-7. No "admin all" policy is left, and each table has an "admin read" policy for SELECT only.
select is(
  (select coalesce(array_agg(p.tablename::text order by p.tablename), '{}')
   from pg_policies p join closed_tables c on c.t = p.tablename and c.batch = 'tr2'
   where p.schemaname = 'public' and p.policyname like '%: admin all'),
  '{}'::text[], 'no "admin all" policy remains on the 13 TR-2 tables');
select is(
  (select coalesce(array_agg(c.t order by c.t), '{}')
   from closed_tables c
   where c.batch = 'tr2' and not exists (select 1 from pg_policies p
                     where p.schemaname = 'public' and p.tablename = c.t
                       and p.policyname like '%: admin read' and p.cmd = 'SELECT')),
  '{}'::text[], 'each of the 13 TR-2 tables has an "admin read" policy for SELECT');
select is(
  (select coalesce(array_agg(p.tablename::text order by p.tablename), '{}')
   from pg_policies p join closed_tables c on c.t = p.tablename and c.batch = 'tr2'
   where p.schemaname = 'public' and p.policyname like '%: admin read'
     and p.qual !~ '(is_admin\(\)|u\.role = ''admin''::text)'),
  '{}'::text[], 'each "admin read" policy keeps the admin condition');

-- 8-9. F4 tables: no permissive browser write policy is left, and each keeps a SELECT policy for the browser.
select is(
  (select coalesce(array_agg(p.tablename || '.' || p.policyname order by p.tablename, p.policyname), '{}')
   from pg_policies p join closed_tables c on c.t = p.tablename and c.batch = 'f4'
   where p.schemaname = 'public' and p.permissive = 'PERMISSIVE' and p.cmd <> 'SELECT'
     and p.roles && array['public', 'anon', 'authenticated']::name[]),
  '{}'::text[], 'no browser write policy remains on the 13 F4 tables');
select is(
  (select coalesce(array_agg(c.t order by c.t), '{}')
   from closed_tables c
   where c.batch = 'f4' and not exists (
     select 1 from pg_policies p
     where p.schemaname = 'public' and p.tablename = c.t and p.permissive = 'PERMISSIVE' and p.cmd = 'SELECT'
       and p.roles && array['public', 'authenticated']::name[])),
  '{}'::text[], 'each of the 13 F4 tables keeps a browser read policy');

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
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000014e1', 'tr2-f4-product', 10);
insert into public.product_variants (id, product_id, sku, price, is_default)
values ('00000000-0000-4000-8000-0000000014e2', '00000000-0000-4000-8000-0000000014e1', 'TR2-F4-1', 10, false);

-- 10-19. An admin session reads, but cannot change an order total, insert an order or delete a banner.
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

-- F4: the same admin session reads the catalog but cannot change a price, add a category, add a supplier or
-- delete a product directly.
select is((select count(*) from public.product_variants where id = '00000000-0000-4000-8000-0000000014e2'), 1::bigint,
  'admin reads the variant');
select throws_ok(
  $$update public.product_variants set price = 0.01 where id = '00000000-0000-4000-8000-0000000014e2'$$,
  '42501', null, 'admin cannot change a variant price directly');
select throws_ok(
  $$insert into public.categories (slug) values ('tr2-f4-category')$$,
  '42501', null, 'admin cannot insert a category directly');
select throws_ok(
  $$insert into public.suppliers (name) values ('tr2-f4-supplier')$$,
  '42501', null, 'admin cannot insert a supplier directly');
select throws_ok(
  $$delete from public.products where id = '00000000-0000-4000-8000-0000000014e1'$$,
  '42501', null, 'admin cannot delete a product directly');

-- 20-21. The API role changes the same rows for its own store.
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
