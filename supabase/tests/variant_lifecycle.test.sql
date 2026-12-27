-- Phase 4 (#754): variant archive / restore and atomic set_default_variant RPC.
-- Ids use prefix 00000000-0000-4000-8000-0000000754..; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

create function pg_temp.id(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000754' || lpad(n::text, 2, '0'))::uuid $$;

insert into auth.users (id, email, raw_app_meta_data) values
  (pg_temp.id(1), 's754-buyer@example.invalid', '{}'::jsonb),
  (pg_temp.id(2), 's754-owner@example.invalid', '{}'::jsonb);
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = pg_temp.id(2);
set local session_replication_role = origin;

insert into public.stores (id, slug, name) values
  (pg_temp.id(90), 's754-other', 'Other Store');

insert into public.products (id, slug, price) values
  (pg_temp.id(11), 's754-teddy', 25);
insert into public.product_variants (id, product_id, sku, price, is_default, sort_order) values
  (pg_temp.id(21), pg_temp.id(11), 'S754-30', 25, true, 0),
  (pg_temp.id(22), pg_temp.id(11), 'S754-50', 40, false, 1),
  (pg_temp.id(23), pg_temp.id(11), 'S754-100', 85, false, 2);

-- Product in another store for cross-store refusal test
insert into public.products (id, store_id, slug, price) values
  (pg_temp.id(12), pg_temp.id(90), 's754-other-p', 15);
insert into public.product_variants (id, store_id, product_id, sku, price, is_default) values
  (pg_temp.id(24), pg_temp.id(90), pg_temp.id(12), 'S754-OTH', 15, true);

-- 1. Cannot archive default variant (ST219)
select throws_ok(
  $$update public.product_variants set archived_at = now() where id = '00000000-0000-4000-8000-000000075421'$$,
  'ST219', null, 'cannot archive default variant'
);

-- 2. Cannot archive variant with active reservation (ST220)
insert into public.reservations (id, variant_id, quantity, customer_name, customer_phone, hold_type, status, created_by)
values (pg_temp.id(41), pg_temp.id(23), 1, 'Buyer', '+994500000754', 'phone', 'active', pg_temp.id(2));
select throws_ok(
  $$update public.product_variants set archived_at = now() where id = '00000000-0000-4000-8000-000000075423'$$,
  'ST220', null, 'cannot archive variant with active reservation'
);

-- 3. Archive non-default unreserved variant succeeds
select lives_ok(
  $$update public.product_variants set archived_at = now() where id = '00000000-0000-4000-8000-000000075422'$$,
  'archiving unreserved non-default variant succeeds'
);

-- 4. Cannot set archived variant as default via update (ST221)
select throws_ok(
  $$update public.product_variants set is_default = true where id = '00000000-0000-4000-8000-000000075422'$$,
  'ST221', null, 'cannot mark archived variant as default'
);

-- 5. Cannot set archived variant as default via RPC (ST221)
select throws_ok(
  $$select public.set_default_variant('00000000-0000-4000-8000-000000075422')$$,
  'ST221', null, 'set_default_variant refuses archived variant'
);

-- 6. Restore archived variant then promote via set_default_variant RPC
update public.product_variants set archived_at = null where id = pg_temp.id(22);
select lives_ok(
  $$select public.set_default_variant('00000000-0000-4000-8000-000000075422')$$,
  'set_default_variant switches default atomically'
);

-- 7-9. Old default demoted, new default promoted, products.price synced
select is((select is_default from public.product_variants where id = pg_temp.id(21)), false, 'old default demoted');
select is((select is_default from public.product_variants where id = pg_temp.id(22)), true, 'new default promoted');
select is((select price from public.products where id = pg_temp.id(11)), 40.00::numeric(10,2), 'products.price synced to new default');

-- 10. Re-archive old default (now non-default), verify excluded from public availability & counter_lookup
update public.product_variants set archived_at = now() where id = pg_temp.id(21);
set local role store_api;
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';
select is(
  (select count(*)::int from public.product_variant_public_availability where variant_id = pg_temp.id(21)),
  0,
  'archived variant excluded from public availability view'
);
select is(
  jsonb_array_length(public.counter_lookup(null, pg_temp.id(11)) -> 'items'),
  2,
  'counter_lookup skips archived variant'
);

-- 11. Cross-store set_default_variant refused
select throws_ok(
  $$select public.set_default_variant('00000000-0000-4000-8000-000000075424')$$,
  '42501', null, 'cross-store set_default_variant refused'
);
reset role;
reset request.jwt.claims;

-- 12. Order line and counter sale line refuse archived variant (ST222)
insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn)
values (pg_temp.id(31), pg_temp.id(1), 'B', '+994500000754', 'x', 25, 25);
select throws_ok(
  $$insert into public.order_items (order_id, product_id, variant_id, quantity, product_price_snapshot, product_title_snapshot, line_total)
    values ('00000000-0000-4000-8000-000000075431', '00000000-0000-4000-8000-000000075411', '00000000-0000-4000-8000-000000075421', 1, 25, 't', 25)$$,
  'ST222', null, 'order_items refuses archived variant'
);

-- 13. Non-existent variant returns ST002 from RPC
select throws_ok(
  $$select public.set_default_variant('00000000-0000-4000-8000-000000075499')$$,
  'ST002', null, 'missing variant raises ST002'
);

select * from finish();
rollback;
