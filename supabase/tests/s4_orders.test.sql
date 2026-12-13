-- Slice S4 WP1 (docs/tasks/s4-stock-flows.md AC 1-5, 10): an online order reserves its stock when it is placed and
-- the stock leaves on hand at courier assignment. Courier returns (AC 6-9) are in s4_orders_courier.test.sql.
-- Variant ids use the prefix 00000000-0000-4000-8000-000000041. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(52);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000041a01', 's4o-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000041a02', 's4o-seller@example.invalid'),
  ('00000000-0000-4000-8000-000000041a03', 's4o-buyer@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin' where id = '00000000-0000-4000-8000-000000041a01';
update public.users set role = 'staff' where id = '00000000-0000-4000-8000-000000041a02';
set local session_replication_role = origin;
update public.site_settings set allow_negative_stock = false where store_id = '00000000-0000-4000-8000-000000000001';

-- Tracked variants V1..V9 and a service variant V0 (041b10) that tracks no stock.
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000041b00', 'pgtap-s4-orders', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-000000041b' || lpad(n::text, 2, '0'))::uuid, '00000000-0000-4000-8000-000000041b00',
       'S4O-V' || n, 10, n = 1, n <> 10
from generate_series(1, 10) n;
insert into public.stock_movements (variant_id, quantity_delta, reason)
select ('00000000-0000-4000-8000-000000041b0' || s.n)::uuid, s.q, 'manual_adjustment'
from (values (1, 5), (2, 1), (4, 3), (5, 2), (9, 4)) s(n, q);
insert into public.coupons (id, code, discount_type, discount_value, max_uses, used_count)
values ('00000000-0000-4000-8000-000000041d01', 'S4-ORDERS', 'fixed', 1, 5, 0);

-- A posted receipt of one line (as s3_freeze_cost.test.sql).
create function pg_temp.receive(p_variant uuid, p_qty numeric, p_cost numeric) returns void language plpgsql as $$
declare v_id uuid := gen_random_uuid(); v_line uuid;
begin
  insert into public.goods_receipts (id, receipt_number, status, created_by, posting_date)
  values (v_id, 'GR-S4O-' || left(v_id::text, 8), 'draft', '00000000-0000-4000-8000-000000041a01', now());
  insert into public.goods_receipt_lines (receipt_id, variant_id, quantity, sort_order)
  values (v_id, p_variant, p_qty, 0) returning id into v_line;
  insert into public.goods_receipt_line_costs (line_id, unit_cost) values (v_line, p_cost);
  perform public.post_goods_receipt(v_id, '00000000-0000-4000-8000-000000041a01');
end $$;
-- An online order through place_order: p_lines is [{"v": variant, "q": quantity, "t": line total}], fee 5.
create function pg_temp.place(p_id uuid, p_lines jsonb, p_coupon uuid default null) returns uuid language sql as $$
  select public.place_order(p_id, '00000000-0000-4000-8000-000000041a03', 'Buyer S4', '+994500000041', 'Baku',
    (select sum((l->>'t')::numeric) from jsonb_array_elements(p_lines) l), case when p_coupon is null then 0 else 1 end,
    (select sum((l->>'t')::numeric) from jsonb_array_elements(p_lines) l) + 5 - case when p_coupon is null then 0 else 1 end,
    (select jsonb_agg(jsonb_build_object('product_id', '00000000-0000-4000-8000-000000041b00', 'variant_id', l->>'v',
       'quantity', (l->>'q')::int, 'product_price_snapshot', (l->>'t')::numeric / (l->>'q')::int,
       'product_title_snapshot', 'S4 item', 'variant_title_snapshot', null, 'sku_snapshot', null, 'line_total', l->>'t'))
     from jsonb_array_elements(p_lines) l), null, 5, p_coupon) $$;
create function pg_temp.status(p_id uuid, p_status text) returns void language sql as $$
  select null::void from public.set_order_status(p_id, p_status::public.order_status, '00000000-0000-4000-8000-000000041a01') $$;
create function pg_temp.avail(p_v uuid) returns numeric language sql as $$
  select pv.on_hand - coalesce((select sum(r.quantity) from public.reservations r
    where r.variant_id = pv.id and r.status = 'active'), 0) from public.product_variants pv where pv.id = p_v $$;
create function pg_temp.on_hand(p_v uuid) returns numeric language sql as $$
  select on_hand from public.product_variants where id = p_v $$;
create function pg_temp.moves(p_order uuid) returns integer language sql as $$
  select count(*)::int from public.stock_movements where reference_type = 'order' and reference_id = p_order::text $$;
create function pg_temp.holds(p_order uuid, p_status text) returns integer language sql as $$
  select count(*)::int from public.reservations r join public.order_items oi on oi.id = r.order_item_id
  where oi.order_id = p_order and r.status = p_status and r.hold_type = 'order_hold' $$;
-- The SQLSTATE and DETAIL a statement raises (null when it succeeds).
create function pg_temp.err(p_sql text) returns jsonb language plpgsql as $$
declare v_state text; v_detail text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_detail = pg_exception_detail;
  return jsonb_build_object('code', v_state, 'detail', v_detail);
end $$;

-- Schema.
select has_column('public', 'orders', 'stock_taken_at_placement', 'orders say whether stock left at placement');
select is((select column_default from information_schema.columns where table_schema = 'public' and table_name = 'orders'
  and column_name = 'stock_taken_at_placement'), 'false', 'a new order reserves (legacy flag defaults to false)');
select has_column('public', 'reservations', 'order_item_id', 'an order hold names its order line');
select hasnt_function('public', 'decrement_order_stock', array['uuid', 'jsonb', 'uuid'], 'decrement_order_stock is gone');
select is(has_function_privilege('store_api', 'public.reserve_order_stock(uuid, uuid)', 'EXECUTE'), false,
  'reserve_order_stock is internal');
select is(has_function_privilege('store_api', 'public.set_order_status(uuid, public.order_status, uuid, jsonb)', 'EXECUTE'),
  true, 'the API may change an order status');
select is(has_function_privilege('authenticated', 'public.set_order_status(uuid, public.order_status, uuid, jsonb)', 'EXECUTE'),
  false, 'a signed-in client may not');
select throws_ok($$select public.create_reservation('00000000-0000-4000-8000-000000041b01', 1, 'X', '1', 1, 0, 'order_hold',
  null, null, '00000000-0000-4000-8000-000000041a01')$$, 'ST018', null, 'an order hold is never created by hand');

-- AC1: placing reserves; on hand stays 5, available is 3, no online_sale.
select lives_ok($$select pg_temp.place('00000000-0000-4000-8000-000000041c01', '[{"v":"00000000-0000-4000-8000-000000041b01","q":2,"t":20}]')$$,
  'AC1 an order for 2 of 5 is placed');
select is(pg_temp.holds('00000000-0000-4000-8000-000000041c01', 'active'), 1, 'AC1 one active order hold for the line');
select is((select r.quantity from public.reservations r join public.order_items oi on oi.id = r.order_item_id
  where oi.order_id = '00000000-0000-4000-8000-000000041c01'), 2::numeric, 'AC1 the hold is for 2');
select is((select row(r.agreed_price, r.created_by, r.customer_name)::text from public.reservations r
  join public.order_items oi on oi.id = r.order_item_id where oi.order_id = '00000000-0000-4000-8000-000000041c01'),
  '(20.00,00000000-0000-4000-8000-000000041a03,"Buyer S4")', 'AC1 the hold carries the line total and the buyer');
select is(pg_temp.on_hand('00000000-0000-4000-8000-000000041b01'), 5::numeric, 'AC1 on hand stays 5');
select is(pg_temp.avail('00000000-0000-4000-8000-000000041b01'), 3::numeric, 'AC1 available is 3');
select is(pg_temp.moves('00000000-0000-4000-8000-000000041c01'), 0, 'AC1 no movement at placement');
select is((select stock_taken_at_placement from public.orders where id = '00000000-0000-4000-8000-000000041c01'), false,
  'AC1 the order is not legacy');
select throws_ok($$insert into public.reservations (reservation_number, variant_id, quantity, customer_name, customer_phone,
  hold_type, agreed_price, created_by, order_item_id) select 'RES-S4DUP', oi.variant_id, 1, 'X', '1', 'order_hold', 1,
  '00000000-0000-4000-8000-000000041a01', oi.id from public.order_items oi where oi.order_id = '00000000-0000-4000-8000-000000041c01'$$,
  '23505', null, 'one active hold per order line');
select throws_ok($$insert into public.reservations (reservation_number, variant_id, quantity, customer_name, customer_phone,
  hold_type, agreed_price, created_by, order_item_id, status, released_by, released_at) select 'RES-S4DEP', oi.variant_id, 1,
  'X', '1', 'deposit', 1, '00000000-0000-4000-8000-000000041a01', oi.id, 'released', '00000000-0000-4000-8000-000000041a01', now()
  from public.order_items oi where oi.order_id = '00000000-0000-4000-8000-000000041c01'$$,
  '23514', null, 'only an order hold names an order line');

-- AC2: available 1, an order for 2 is refused with the flag off and on; nothing is saved.
select throws_ok($$select pg_temp.place('00000000-0000-4000-8000-000000041c02', '[{"v":"00000000-0000-4000-8000-000000041b02","q":2,"t":20}]')$$,
  'ST014', null, 'AC2 an order above available is refused (flag off)');
update public.site_settings set allow_negative_stock = true where store_id = '00000000-0000-4000-8000-000000000001';
select throws_ok($$select pg_temp.place('00000000-0000-4000-8000-000000041c02', '[{"v":"00000000-0000-4000-8000-000000041b02","q":2,"t":20}]')$$,
  'ST014', null, 'AC2 an order above available is refused (flag on)');
update public.site_settings set allow_negative_stock = false where store_id = '00000000-0000-4000-8000-000000000001';
select is((select count(*)::int from public.orders where id = '00000000-0000-4000-8000-000000041c02')
  + (select count(*)::int from public.order_items where order_id = '00000000-0000-4000-8000-000000041c02')
  + (select count(*)::int from public.reservations where variant_id = '00000000-0000-4000-8000-000000041b02'), 0,
  'AC2 no order, line or hold is saved');

-- AC3: a cancel at pending or phone_verified releases the holds, writes no movement and releases the coupon.
select lives_ok($$select pg_temp.place('00000000-0000-4000-8000-000000041c03', '[{"v":"00000000-0000-4000-8000-000000041b01","q":1,"t":10}]',
  '00000000-0000-4000-8000-000000041d01')$$, 'AC3 an order with a coupon is placed');
select lives_ok($$select pg_temp.status('00000000-0000-4000-8000-000000041c01', 'cancelled')$$, 'AC3 a pending order is cancelled');
select is((select count(*)::int from public.reservations r join public.order_items oi on oi.id = r.order_item_id
  where oi.order_id = '00000000-0000-4000-8000-000000041c01' and r.status = 'released' and r.release_reason = 'Order cancelled'
  and r.released_by = '00000000-0000-4000-8000-000000041a01'), 1, 'AC3 its hold is released by the owner');
select lives_ok($$select pg_temp.status('00000000-0000-4000-8000-000000041c03', 'phone_verified');
  select pg_temp.status('00000000-0000-4000-8000-000000041c03', 'cancelled')$$, 'AC3 a phone_verified order is cancelled');
select is(pg_temp.holds('00000000-0000-4000-8000-000000041c03', 'released'), 1, 'AC3 its hold is released');
select is(pg_temp.moves('00000000-0000-4000-8000-000000041c01') + pg_temp.moves('00000000-0000-4000-8000-000000041c03'), 0,
  'AC3 no movement is written');
select is(pg_temp.on_hand('00000000-0000-4000-8000-000000041b01'), 5::numeric, 'AC3 on hand is unchanged');
select is(pg_temp.avail('00000000-0000-4000-8000-000000041b01'), 5::numeric, 'AC3 available is back to 5');
select is((select used_count from public.coupons where id = '00000000-0000-4000-8000-000000041d01'), 0, 'AC3 the coupon is released');

-- AC4: assignment takes one online_sale per tracked line at the line's kept cost; available does not change.
select pg_temp.receive('00000000-0000-4000-8000-000000041b03', 4, 10);
select pg_temp.place('00000000-0000-4000-8000-000000041c04', '[{"v":"00000000-0000-4000-8000-000000041b03","q":2,"t":40},
  {"v":"00000000-0000-4000-8000-000000041b04","q":1,"t":15},{"v":"00000000-0000-4000-8000-000000041b10","q":1,"t":3}]');
select pg_temp.receive('00000000-0000-4000-8000-000000041b03', 4, 20);
create temp table s4_before as select pg_temp.avail('00000000-0000-4000-8000-000000041b03') a3,
  pg_temp.avail('00000000-0000-4000-8000-000000041b04') a4;
select lives_ok($$select pg_temp.status('00000000-0000-4000-8000-000000041c04', 'phone_verified');
  select pg_temp.status('00000000-0000-4000-8000-000000041c04', 'courier_assigned')$$, 'AC4 the order is handed to a courier');
select is((select count(*)::int from public.stock_movements where reference_id = '00000000-0000-4000-8000-000000041c04'
  and reason = 'online_sale'), 2, 'AC4 one online_sale per tracked line');
select is((select array_agg(quantity_delta order by variant_id) from public.stock_movements
  where reference_id = '00000000-0000-4000-8000-000000041c04'), array[-2, -1]::numeric[], 'AC4 each line leaves in full');
select is((select smc.unit_cost from public.stock_movements sm join public.stock_movement_costs smc on smc.movement_id = sm.id
  where sm.reference_id = '00000000-0000-4000-8000-000000041c04' and sm.variant_id = '00000000-0000-4000-8000-000000041b03'),
  (select oic.unit_cost from public.order_item_costs oic join public.order_items oi on oi.id = oic.item_id
   where oi.order_id = '00000000-0000-4000-8000-000000041c04' and oi.variant_id = '00000000-0000-4000-8000-000000041b03'),
  'AC4 the movement goes out at the cost the line kept');
select is((select unit_cost from public.order_item_costs oic join public.order_items oi on oi.id = oic.item_id
  where oi.order_id = '00000000-0000-4000-8000-000000041c04' and oi.variant_id = '00000000-0000-4000-8000-000000041b03'),
  10::numeric, 'AC4 the kept cost is the average at placement, not the later 15');
select is(pg_temp.holds('00000000-0000-4000-8000-000000041c04', 'active'), 0, 'AC4 no hold stays active');
select is((select count(*)::int from public.reservations r join public.order_items oi on oi.id = r.order_item_id
  where oi.order_id = '00000000-0000-4000-8000-000000041c04' and r.status = 'fulfilled'
  and r.fulfilled_by = '00000000-0000-4000-8000-000000041a01'), 2, 'AC4 the holds are fulfilled by the owner');
select is(array[pg_temp.avail('00000000-0000-4000-8000-000000041b03'), pg_temp.avail('00000000-0000-4000-8000-000000041b04')],
  (select array[a3, a4] from s4_before), 'AC4 available is unchanged by the step');

-- AC5: the till sold a reserved unit; assignment is refused with the short item, flag off and on; nothing changes.
select pg_temp.place('00000000-0000-4000-8000-000000041c05', '[{"v":"00000000-0000-4000-8000-000000041b05","q":2,"t":20}]');
select pg_temp.status('00000000-0000-4000-8000-000000041c05', 'phone_verified');
select public.post_counter_sale(jsonb_build_object('id', '00000000-0000-4000-8000-000000041f05', 'sold_at', now(),
  'payment_method', 'cash', 'note', null, 'displayed_total', 10, 'bundle_discount', 0, 'owner_discount', 0, 'total_amount', 10,
  'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', '00000000-0000-4000-8000-000000041b05',
  'quantity', 1, 'charged_unit_price', 10, 'bundle_id', null, 'net_line_total', 10))), 'h-s4o-5', '00000000-0000-4000-8000-000000041a02');
create temp table s4_short as select pg_temp.err($$select pg_temp.status('00000000-0000-4000-8000-000000041c05', 'courier_assigned')$$) e;
select is((select e->>'code' from s4_short), 'ST070', 'AC5 assignment short of on hand is refused (flag off)');
select is((select (e->>'detail')::jsonb from s4_short),
  '[{"sku": "S4O-V5", "title": "S4 item", "needed": 2, "on_hand": 1, "variant_id": "00000000-0000-4000-8000-000000041b05"}]'::jsonb,
  'AC5 the refusal names the short item with on hand and needed');
update public.site_settings set allow_negative_stock = true where store_id = '00000000-0000-4000-8000-000000000001';
select throws_ok($$select pg_temp.status('00000000-0000-4000-8000-000000041c05', 'courier_assigned')$$, 'ST070', null,
  'AC5 refused with the flag on too');
update public.site_settings set allow_negative_stock = false where store_id = '00000000-0000-4000-8000-000000000001';
select is((select status::text from public.orders where id = '00000000-0000-4000-8000-000000041c05'), 'phone_verified',
  'AC5 the order stays phone_verified');
select is(array[pg_temp.holds('00000000-0000-4000-8000-000000041c05', 'active'), pg_temp.moves('00000000-0000-4000-8000-000000041c05'),
  pg_temp.on_hand('00000000-0000-4000-8000-000000041b05')::int], array[1, 0, 1], 'AC5 the hold stays, no movement, on hand 1');

-- AC10: an order placed before S4 (online_sale at placement, no hold) cancels back once, as before.
insert into public.orders (id, user_id, status, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn,
  delivery_fee_azn, stock_taken_at_placement) values
  ('00000000-0000-4000-8000-000000041c0a', '00000000-0000-4000-8000-000000041a03', 'pending', 'L', '1', 'x', 20, 20, null, true),
  ('00000000-0000-4000-8000-000000041c0b', '00000000-0000-4000-8000-000000041a03', 'phone_verified', 'L', '1', 'x', 10, 15, 5, true);
insert into public.order_items (order_id, product_id, variant_id, quantity, product_price_snapshot, product_title_snapshot, line_total)
values ('00000000-0000-4000-8000-000000041c0a', '00000000-0000-4000-8000-000000041b00', '00000000-0000-4000-8000-000000041b09', 2, 10, 'L', 20),
       ('00000000-0000-4000-8000-000000041c0b', '00000000-0000-4000-8000-000000041b00', '00000000-0000-4000-8000-000000041b09', 1, 10, 'L', 10);
insert into public.stock_movements (variant_id, quantity_delta, reason, reference_type, reference_id) values
  ('00000000-0000-4000-8000-000000041b09', -2, 'online_sale', 'order', '00000000-0000-4000-8000-000000041c0a'),
  ('00000000-0000-4000-8000-000000041b09', -1, 'online_sale', 'order', '00000000-0000-4000-8000-000000041c0b');
select is((select restocked_count from public.set_order_status('00000000-0000-4000-8000-000000041c0a', 'cancelled',
  '00000000-0000-4000-8000-000000041a01')), 1, 'AC10 a legacy cancel restocks');
select is((select array_agg(quantity_delta) from public.stock_movements where reference_id = '00000000-0000-4000-8000-000000041c0a'
  and reason = 'customer_return'), array[2]::numeric[], 'AC10 its stock comes back once');
select lives_ok($$select pg_temp.status('00000000-0000-4000-8000-000000041c0b', 'courier_assigned')$$,
  'AC10 a legacy order is handed to a courier');
select is(pg_temp.moves('00000000-0000-4000-8000-000000041c0b'), 1, 'AC10 assignment takes nothing more out of a legacy order');
select pg_temp.status('00000000-0000-4000-8000-000000041c0b', 'cancelled');
select is(pg_temp.on_hand('00000000-0000-4000-8000-000000041b09'), 4::numeric, 'AC10 a legacy cancel after assignment restocks as before');

-- Ledger invariants for this file's variants.
select is_empty($$select pv.id from public.product_variants pv where pv.id::text like '00000000-0000-4000-8000-000000041b%'
  and pv.on_hand <> coalesce((select sum(quantity_delta) from public.stock_movements sm where sm.variant_id = pv.id), 0)$$,
  'on hand equals the ledger');
select is_empty($$select sm.id from public.stock_movements sm where sm.variant_id::text like '00000000-0000-4000-8000-000000041b%'
  and not exists (select 1 from public.stock_movement_costs c where c.movement_id = sm.id)$$, 'every movement is valued');
select is_empty($$select v from (select ('00000000-0000-4000-8000-000000041b0' || n)::uuid v from generate_series(1, 9) n) s
  where v <> '00000000-0000-4000-8000-000000041b05' and pg_temp.avail(v) < 0$$, 'no order step leaves available below 0');
select is(-pg_temp.avail('00000000-0000-4000-8000-000000041b05'), (select sum(l.quantity)::numeric from public.counter_sale_lines l
  where l.variant_id = '00000000-0000-4000-8000-000000041b05' and l.reservation_override), 'V5 short by exactly the till override');

select * from finish();
rollback;
