-- #785 US-5: admin_delete_variant deletes a variant without history and refuses the default one and one with history.
-- Ids use prefix 00000000-0000-4000-8000-0000000785..; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

create function pg_temp.id(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000785' || lpad(n::text, 2, '0'))::uuid $$;

insert into auth.users (id, email, raw_app_meta_data) values
  (pg_temp.id(1), 's785-buyer@example.invalid', '{}'::jsonb);

insert into public.products (id, slug, price) values
  (pg_temp.id(11), 's785-teddy', 25);
insert into public.product_variants (id, product_id, sku, price, is_default, sort_order) values
  (pg_temp.id(21), pg_temp.id(11), 'S785-30', 25, true, 0),
  (pg_temp.id(22), pg_temp.id(11), 'S785-50', 40, false, 1),
  (pg_temp.id(23), pg_temp.id(11), 'S785-70', 55, false, 2),
  (pg_temp.id(24), pg_temp.id(11), 'S785-90', 70, false, 3),
  (pg_temp.id(25), pg_temp.id(11), 'S785-95', 75, false, 4);

insert into public.variant_barcodes (variant_id, barcode, source, is_primary)
values (pg_temp.id(22), '7850000000022', 'internal', true);

insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn)
values (pg_temp.id(31), pg_temp.id(1), 'B', '+994500000785', 'x', 55, 55);
insert into public.order_items (order_id, product_id, variant_id, quantity, product_price_snapshot, product_title_snapshot, line_total)
values (pg_temp.id(31), pg_temp.id(11), pg_temp.id(23), 1, 55, 't', 55);

select public.set_opening_cost(pg_temp.id(22), 5);
select public.set_opening_cost(pg_temp.id(24), 5);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values (pg_temp.id(24), 1, 'manual_adjustment');

insert into public.variant_cost_corrections (variant_id, actor_id, old_cost, new_cost, note)
values (pg_temp.id(25), pg_temp.id(1), 5, 8, 'invoice was wrong');
select throws_ok(
  $$select public.admin_delete_variant('00000000-0000-4000-8000-000000078525', '00000000-0000-4000-8000-000000078501')$$,
  'ST224', null, 'refuses a variant with a cost correction'
);
select is(
  (select count(*)::int from public.variant_cost_corrections where variant_id = pg_temp.id(25)),
  1,
  'the cost correction stays'
);

select throws_ok(
  $$select public.admin_delete_variant('00000000-0000-4000-8000-000000078521', '00000000-0000-4000-8000-000000078501')$$,
  'ST219', null, 'refuses the default variant'
);
select throws_ok(
  $$select public.admin_delete_variant('00000000-0000-4000-8000-000000078523', '00000000-0000-4000-8000-000000078501')$$,
  'ST224', null, 'refuses a variant with an order line'
);
select throws_ok(
  $$select public.admin_delete_variant('00000000-0000-4000-8000-000000078524', '00000000-0000-4000-8000-000000078501')$$,
  'ST224', null, 'refuses a variant with a stock movement'
);
select is(
  (select count(*)::int from public.product_variants where product_id = pg_temp.id(11)),
  5,
  'refusals delete no variant'
);
select is(
  (select variant_id from public.order_items where order_id = pg_temp.id(31)),
  pg_temp.id(23),
  'the order line keeps its variant'
);
select is(
  (select count(*)::int from public.stock_movements where variant_id = pg_temp.id(24)),
  1,
  'the stock movement stays'
);

select is(
  (select count(*)::int from public.variant_barcodes where variant_id = pg_temp.id(22)),
  1,
  'the variant has a barcode before delete'
);
select lives_ok(
  $$select public.admin_delete_variant('00000000-0000-4000-8000-000000078522', '00000000-0000-4000-8000-000000078501')$$,
  'deletes a variant without history'
);
select is(
  (select count(*)::int from public.product_variants where id = pg_temp.id(22)),
  0,
  'the variant is gone'
);
select is(
  (select count(*)::int from public.variant_barcodes where variant_id = pg_temp.id(22)),
  0,
  'its barcode went with it'
);
select is(
  (select count(*)::int from public.variant_costs where variant_id = pg_temp.id(22)),
  0,
  'its cost went with it'
);
select throws_ok(
  $$select public.admin_delete_variant('00000000-0000-4000-8000-000000078522', '00000000-0000-4000-8000-000000078501')$$,
  'ST002', null, 'a missing variant raises ST002'
);
select ok(
  not has_function_privilege('authenticated', 'public.admin_delete_variant(uuid, uuid)', 'execute'),
  'authenticated cannot call it'
);

select * from finish();
rollback;
