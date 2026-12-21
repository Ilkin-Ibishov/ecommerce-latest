-- Slice S9 (docs/archive/tasks/s9-manual-orders.md AC 11-15): staff change an order before a courier is assigned; a raised
-- total on a confirmed order waits for the customer's yes before a courier. Ids use the prefix
-- 00000000-0000-4000-8000-000000092. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000092a01', 's9e-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000092a02', 's9e-seller@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000092a01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-000000092a02';
set local session_replication_role = origin;
update public.site_settings set allow_negative_stock = false where store_id = '00000000-0000-4000-8000-000000000001';

insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000092b00', 'pgtap-s9-edit', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-000000092b0' || n)::uuid, '00000000-0000-4000-8000-000000092b00', 'S9E-V' || n, 10, n = 1, true
from generate_series(1, 3) n;
select public.set_opening_cost(pv.id, 1) from public.product_variants pv where pv.product_id = '00000000-0000-4000-8000-000000092b00';
insert into public.stock_movements (variant_id, quantity_delta, reason) values
  ('00000000-0000-4000-8000-000000092b01', 5, 'manual_adjustment'),
  ('00000000-0000-4000-8000-000000092b02', 2, 'manual_adjustment'),
  ('00000000-0000-4000-8000-000000092b03', 1, 'manual_adjustment');

-- Order E1: phone order, 2 x V1 at 8 (an old price) and 1 x V2 at 8, fee 3, total 27.
select public.place_manual_order('00000000-0000-4000-8000-000000092c01', '00000000-0000-4000-8000-000000092a02', 'whatsapp',
  'Edit buyer', '+994500000093', 'Baku', 24,
  '[{"product_id":"00000000-0000-4000-8000-000000092b00","variant_id":"00000000-0000-4000-8000-000000092b01","quantity":2,"product_price_snapshot":8,"product_title_snapshot":"E","line_total":16},
    {"product_id":"00000000-0000-4000-8000-000000092b00","variant_id":"00000000-0000-4000-8000-000000092b02","quantity":1,"product_price_snapshot":8,"product_title_snapshot":"E","line_total":8}]',
  null, null, 3);
create function pg_temp.line(p_order uuid, p_v text) returns uuid language sql as $$
  select id from public.order_items where order_id = p_order and variant_id = ('00000000-0000-4000-8000-000000092b0' || p_v)::uuid $$;
create function pg_temp.held(p_v text) returns numeric language sql as $$
  select coalesce(sum(quantity), 0) from public.reservations
  where variant_id = ('00000000-0000-4000-8000-000000092b0' || p_v)::uuid and status = 'active' $$;
create function pg_temp.edit(p_items jsonb, p_subtotal numeric, p_order uuid default '00000000-0000-4000-8000-000000092c01')
returns jsonb language sql as $$
  select public.edit_order(p_order, '00000000-0000-4000-8000-000000092a02', null, p_items, p_subtotal, 0, false, null) $$;

-- AC11: keep V1 at its old price with 3 units, drop V2, add V3 at the current price 10.
select is(pg_temp.edit(jsonb_build_array(
    jsonb_build_object('item_id', pg_temp.line('00000000-0000-4000-8000-000000092c01', '1'), 'quantity', 3),
    jsonb_build_object('product_id', '00000000-0000-4000-8000-000000092b00', 'variant_id', '00000000-0000-4000-8000-000000092b03',
      'quantity', 1, 'product_price_snapshot', 10, 'product_title_snapshot', 'E', 'line_total', 10)), 34)
  - 'old_total' - 'status', '{"new_total": 37.00, "reconfirm": true}'::jsonb, 'AC11 the edit returns the new total and asks again');
select is((select line_total from public.order_items where id = pg_temp.line('00000000-0000-4000-8000-000000092c01', '1')),
  24.00::numeric, 'AC11 a kept line keeps its old price');
select is(pg_temp.line('00000000-0000-4000-8000-000000092c01', '2'), null, 'AC11 a removed line is gone');
select is((select row(subtotal_azn, discount_azn, delivery_fee_azn, total_azn)::text from public.orders
  where id = '00000000-0000-4000-8000-000000092c01'), '(34.00,0.00,3.00,37.00)', 'AC11 subtotal and total recomputed');
select is(array[pg_temp.held('1'), pg_temp.held('2'), pg_temp.held('3')], array[3, 0, 1]::numeric[], 'AC11 holds follow the lines');
select is((select count(*)::int from public.reservations where variant_id = '00000000-0000-4000-8000-000000092b02'
  and status = 'released' and order_item_id is null), 1, 'AC11 the removed line''s hold is kept as history');

-- AC12: an edit above available is refused and changes nothing.
select throws_ok($$select pg_temp.edit(jsonb_build_array(
    jsonb_build_object('item_id', pg_temp.line('00000000-0000-4000-8000-000000092c01', '1'), 'quantity', 6)), 48)$$,
  'ST014', null, 'AC12 more than available is refused');
select is(pg_temp.held('1'), 3::numeric, 'AC12 the holds are as before');
select throws_ok($$select pg_temp.edit(jsonb_build_array(
    jsonb_build_object('item_id', pg_temp.line('00000000-0000-4000-8000-000000092c01', '1'), 'quantity', 2)), 99)$$,
  'OR013', null, 'AC11 a stale subtotal is refused');
select throws_ok($$select pg_temp.edit(jsonb_build_array(
    jsonb_build_object('item_id', '00000000-0000-4000-8000-000000092fff', 'quantity', 1)), 10)$$,
  'OR012', null, 'AC11 a kept line must be a line of the order');
select throws_ok($$select pg_temp.edit('[]'::jsonb, 0)$$, 'P0001', null, 'AC11 an order keeps at least one line');

-- Contact edits.
select lives_ok($$select public.edit_order('00000000-0000-4000-8000-000000092c01', '00000000-0000-4000-8000-000000092a02',
  '{"delivery_address":"Sumqayit","notes":"ring twice"}', null, 34, 0, false, null)$$, 'AC11 contact may change');
select is((select row(customer_name, delivery_address, notes)::text from public.orders where id = '00000000-0000-4000-8000-000000092c01'),
  '("Edit buyer",Sumqayit,"ring twice")', 'AC11 only the given fields change');
select throws_ok($$select public.edit_order('00000000-0000-4000-8000-000000092c01', '00000000-0000-4000-8000-000000092a02',
  '{"customer_name":"  "}', null, 34, 0, false, null)$$, '22023', null, 'AC11 a name cannot become empty');

-- AC13: "confirm again" blocks courier assignment until an answered call.
select is((select confirmed_total from public.orders where id = '00000000-0000-4000-8000-000000092c01'), 27.00::numeric,
  'AC13 the order waits for the customer''s yes and keeps the total they agreed to');
select is((select row(reconfirm, reconfirm_total)::text from public.order_marks where order_id = '00000000-0000-4000-8000-000000092c01'),
  '(t,37.00)', 'AC13 the marks show the total to confirm');
-- An edit back to the agreed total clears it; raising it again asks again (audit finding 5).
select is(pg_temp.edit(jsonb_build_array(
    jsonb_build_object('item_id', pg_temp.line('00000000-0000-4000-8000-000000092c01', '1'), 'quantity', 3)), 24)->'reconfirm',
  'false'::jsonb, 'AC13 an edit back to the agreed total asks nothing');
select is((select confirmed_total from public.orders where id = '00000000-0000-4000-8000-000000092c01'), null,
  'AC13 and clears the wait');
select is(pg_temp.edit(jsonb_build_array(
    jsonb_build_object('item_id', pg_temp.line('00000000-0000-4000-8000-000000092c01', '1'), 'quantity', 3),
    jsonb_build_object('product_id', '00000000-0000-4000-8000-000000092b00', 'variant_id', '00000000-0000-4000-8000-000000092b03',
      'quantity', 1, 'product_price_snapshot', 10, 'product_title_snapshot', 'E', 'line_total', 10)), 34)->'reconfirm',
  'true'::jsonb, 'AC13 raising it again asks again');
select throws_ok($$select public.set_order_status('00000000-0000-4000-8000-000000092c01', 'ready_for_dispatch', '00000000-0000-4000-8000-000000092a01')$$,
  'OR008', null, 'AC13 no courier before the customer confirms');
select public.log_order_call('00000000-0000-4000-8000-000000092c01', '00000000-0000-4000-8000-000000092a02', 'no_answer', false);
select is((select confirmed_total from public.orders where id = '00000000-0000-4000-8000-000000092c01'), 27.00::numeric,
  'AC13 a call without an answer changes nothing');
select public.log_order_call('00000000-0000-4000-8000-000000092c01', '00000000-0000-4000-8000-000000092a02', 'answered', false, 'ok 37');
select is((select confirmed_total from public.orders where id = '00000000-0000-4000-8000-000000092c01'), null,
  'AC13 an answered call clears it');
select is(pg_temp.edit(jsonb_build_array(
    jsonb_build_object('item_id', pg_temp.line('00000000-0000-4000-8000-000000092c01', '1'), 'quantity', 1),
    jsonb_build_object('item_id', pg_temp.line('00000000-0000-4000-8000-000000092c01', '3'), 'quantity', 1)), 18)->'reconfirm',
  'false'::jsonb, 'AC13 a lower total asks nothing');
select lives_ok($$select public.set_order_status('00000000-0000-4000-8000-000000092c01', 'ready_for_dispatch', '00000000-0000-4000-8000-000000092a01')$$,
  'AC13 the courier is assigned once confirmed');

-- AC14: no edit once a courier is assigned.
select throws_ok($$select pg_temp.edit(jsonb_build_array(
    jsonb_build_object('item_id', pg_temp.line('00000000-0000-4000-8000-000000092c01', '1'), 'quantity', 1)), 8)$$,
  'OR001', null, 'AC14 an assigned order is not edited');
select throws_ok($$select public.edit_order('00000000-0000-4000-8000-000000092c01', '00000000-0000-4000-8000-000000092a02',
  '{"notes":"x"}', null, 18, 0, false, null)$$, 'OR001', null, 'AC14 not even its contact');

-- AC15: an order placed before S4 keeps its lines.
insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn,
  delivery_fee_azn, stock_taken_at_placement) values
  ('00000000-0000-4000-8000-000000092c02', '00000000-0000-4000-8000-000000092a01', 'Old', '1', 'Baku', 10, 10, 0, true);
insert into public.order_items (order_id, product_id, variant_id, quantity, product_price_snapshot, product_title_snapshot, line_total)
values ('00000000-0000-4000-8000-000000092c02', '00000000-0000-4000-8000-000000092b00', '00000000-0000-4000-8000-000000092b01', 1, 10, 'E', 10);
select throws_ok($$select pg_temp.edit(jsonb_build_array(
    jsonb_build_object('item_id', pg_temp.line('00000000-0000-4000-8000-000000092c02', '1'), 'quantity', 2)), 20,
    '00000000-0000-4000-8000-000000092c02')$$, 'OR002', null, 'AC15 a pre-S4 order keeps its lines');
select lives_ok($$select public.edit_order('00000000-0000-4000-8000-000000092c02', '00000000-0000-4000-8000-000000092a02',
  '{"customer_phone":"+994500000094"}', null, 10, 0, false, null)$$, 'AC15 its contact may change');
select is((select new_status from public.order_status_history where order_id = '00000000-0000-4000-8000-000000092c01'
  and old_status = 'phone_verified'), 'ready_for_dispatch', 'AC13 the assignment is in the history');

select * from finish();
rollback;
