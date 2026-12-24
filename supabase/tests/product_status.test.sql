-- #658: a product is active, hidden or archived. Who reads it, where it may be sold, what an archive refuses and how
-- plan limits count it. Ids use the prefix 00000000-0000-4000-8000-0000000658..; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

create function pg_temp.id(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000658' || lpad(n::text, 2, '0'))::uuid $$;

insert into auth.users (id, email, raw_app_meta_data) values
  (pg_temp.id(1), 's658-buyer@example.invalid', '{}'::jsonb),
  (pg_temp.id(2), 's658-owner@example.invalid', '{}'::jsonb);
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = pg_temp.id(2);
set local session_replication_role = origin;

-- Products 11 active, 12 hidden, 13 archived (one variant each), 14 a gift box with 11 as a part.
insert into public.products (id, slug, price) values
  (pg_temp.id(11), 's658-active', 10), (pg_temp.id(12), 's658-hidden', 10), (pg_temp.id(13), 's658-archived', 10);
insert into public.products (id, slug, price, kind) values (pg_temp.id(14), 's658-box', 30, 'bundle');
insert into public.product_variants (id, product_id, price, is_default) values
  (pg_temp.id(21), pg_temp.id(11), 10, true), (pg_temp.id(22), pg_temp.id(12), 10, true),
  (pg_temp.id(23), pg_temp.id(13), 10, true), (pg_temp.id(24), pg_temp.id(14), 30, true);
insert into public.product_translations (product_id, lang_code, title) values
  (pg_temp.id(11), 'az', 'S658 aktiv'), (pg_temp.id(12), 'az', 'S658 gizli'), (pg_temp.id(14), 'az', 'S658 qutu');
set local session_replication_role = replica;
insert into public.bundle_parts (box_product_id, line_no, variant_id, quantity)
values (pg_temp.id(14), 1, pg_temp.id(21), 1);
set local session_replication_role = origin;

-- 1-3. New column, default and its values.
select is((select status from public.products where id = pg_temp.id(11)), 'active', 'a new product is active');
update public.products set status = 'hidden' where id = pg_temp.id(12);
update public.products set status = 'archived' where id = pg_temp.id(13);
select isnt((select status_changed_at from public.products where id = pg_temp.id(12)), null, 'a status change is stamped');
select throws_ok($$update public.products set status = 'draft' where id = pg_temp.id(11)$$, '23514', null,
  'only active, hidden and archived are allowed');

-- 4-9. Visitors and customers read only active products and their titles; the team reads every product.
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-000000000001"}';
set local role anon;
select is((select count(*)::int from public.products where slug like 's658-%'), 2, 'anon reads the active product and the box');
select is((select count(*)::int from public.product_translations where title like 'S658%'), 2,
  'anon does not read a hidden product''s title');
reset role;
set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000065801"}';
set local role authenticated;
select is((select count(*)::int from public.products where slug like 's658-%'), 2, 'a customer reads only active products');
select is((select count(*)::int from public.products p join public.product_translations t on t.product_id = p.id
           where p.slug = 's658-hidden'), 0, 'a customer gets no hidden product through a join');
reset role;
set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000065802"}';
set local role authenticated;
select is((select count(*)::int from public.products where slug like 's658-%'), 4, 'the owner reads every product');
select is((select count(*)::int from public.product_translations where title like 'S658%'), 3, 'and every title');
reset role;
reset request.jwt.claims;

-- 10-11. The shop window's search and category counts leave hidden products out, also for the API.
set local role store_api;
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';
select is((select count(*)::int from public.search_products('s658', 'az')), 2, 'search finds the active product and the box');
select is((select count(*)::int from public.search_products('s658 gizli', 'az')), 0, 'search does not find the hidden product');

-- 12-13. The till finds a hidden product, not an archived one.
select is(jsonb_array_length(public.counter_lookup(null, pg_temp.id(12)) -> 'items'), 1, 'the till finds a hidden product');
select is(jsonb_array_length(public.counter_lookup(null, pg_temp.id(13)) -> 'items'), 0, 'the till does not find an archived product');
reset role;
reset request.jwt.claims;
reset request.headers;

-- 14-17. Order lines: online takes only active products, a phone order also takes hidden ones, none takes archived.
insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn) values
  (pg_temp.id(31), pg_temp.id(1), 'B', '+994500000658', 'x', 10, 10);
insert into public.orders (id, user_id, source, entered_by, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn)
values (pg_temp.id(32), null, 'phone', pg_temp.id(2), 'B', '+994500000658', 'x', 10, 10);
select lives_ok($$insert into public.order_items (order_id, product_id, variant_id, quantity, product_price_snapshot, product_title_snapshot, line_total)
  values (pg_temp.id(31), pg_temp.id(11), pg_temp.id(21), 1, 10, 'a', 10)$$, 'an online order takes an active product');
select throws_ok($$insert into public.order_items (order_id, product_id, variant_id, quantity, product_price_snapshot, product_title_snapshot, line_total)
  values (pg_temp.id(31), pg_temp.id(12), pg_temp.id(22), 1, 10, 'a', 10)$$, 'ST216', null, 'an online order refuses a hidden product');
select lives_ok($$insert into public.order_items (order_id, product_id, variant_id, quantity, product_price_snapshot, product_title_snapshot, line_total)
  values (pg_temp.id(32), pg_temp.id(12), pg_temp.id(22), 1, 10, 'a', 10)$$, 'a phone order takes a hidden product');
select throws_ok($$insert into public.order_items (order_id, product_id, variant_id, quantity, product_price_snapshot, product_title_snapshot, line_total)
  values (pg_temp.id(32), pg_temp.id(13), pg_temp.id(23), 1, 10, 'a', 10)$$, 'ST215', null, 'no order takes an archived product');

-- 18-20. Archive rules: a part of a box on sale and a box with an open batch are refused.
select throws_ok($$update public.products set status = 'archived' where id = pg_temp.id(11)$$, 'ST217', null,
  'a part of a box on sale cannot be archived');
select lives_ok($$update public.products set status = 'hidden' where id = pg_temp.id(11)$$, 'it can be hidden');
update public.products set status = 'active' where id = pg_temp.id(11);
set local session_replication_role = replica;
insert into public.assembly_batches (id, batch_number, box_product_id, box_variant_id, planned, created_by)
values (pg_temp.id(41), 'S658-1', pg_temp.id(14), pg_temp.id(24), 1, pg_temp.id(2));
set local session_replication_role = origin;
select throws_ok($$update public.products set status = 'archived' where id = pg_temp.id(14)$$, 'ST218', null,
  'a box with an open batch cannot be archived');

-- 21-24. Plan limits count active products and the others only while they have stock (rule 07).
insert into public.stores (id, slug, status) values ('00000000-0000-4000-8000-0000000658f0', 'pgtap-658-limits', 'active');
insert into public.products (id, store_id, slug, price, status) values
  (pg_temp.id(51), '00000000-0000-4000-8000-0000000658f0', 's658l-1', 10, 'active'),
  (pg_temp.id(52), '00000000-0000-4000-8000-0000000658f0', 's658l-2', 10, 'hidden');
select is(public.plan_product_count('00000000-0000-4000-8000-0000000658f0'), 1, 'a hidden product with no stock does not count');
insert into public.store_plan_limits (store_id, products, staff) values ('00000000-0000-4000-8000-0000000658f0', 1, null);
select lives_ok($$insert into public.products (id, store_id, slug, price, status)
  values (pg_temp.id(53), '00000000-0000-4000-8000-0000000658f0', 's658l-3', 10, 'hidden')$$,
  'a product created hidden takes no slot at the limit');
select throws_ok($$update public.products set status = 'active' where id = pg_temp.id(52)$$, 'ST152', 'plan_limit_reached',
  'restoring a product with no stock at the limit is refused');
select throws_ok($$insert into public.products (id, store_id, slug, price)
  values (pg_temp.id(54), '00000000-0000-4000-8000-0000000658f0', 's658l-4', 10)$$, 'ST152', 'plan_limit_reached',
  'a new active product at the limit is still refused');

select * from finish();
rollback;
