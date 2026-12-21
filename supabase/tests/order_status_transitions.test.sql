-- pgTAP tests for public.set_order_status (ORD-002, ORD-003, API-004).
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

-- Fixtures: admin actor, customer, product with one tracked and one non-tracked variant
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000002a1', 'admin-ord@example.invalid'),
  ('00000000-0000-4000-8000-0000000002a2', 'cust-ord@example.invalid');

set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000002a1';
set local session_replication_role = origin;

insert into public.products (id, slug, price)
values ('00000000-0000-4000-8000-0000000002b0', 'pt-order-status-product', 40);

insert into public.product_variants (id, product_id, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-0000000002b1', '00000000-0000-4000-8000-0000000002b0', 40, true, true),
  ('00000000-0000-4000-8000-0000000002b2', '00000000-0000-4000-8000-0000000002b0', 10, false, false);
-- #321: stock comes in only on a variant with a cost, so the fixture gives its variants an opening cost.
select public.set_opening_cost(v, 1) from unnest(array['00000000-0000-4000-8000-0000000002b1']::uuid[]) v;

select public.set_variant_stock_safe('00000000-0000-4000-8000-0000000002b1'::uuid, 10::numeric);

-- Order 1: pending order with tracked (qty 2) and non-tracked (qty 1) items
insert into public.orders (id, user_id, status, subtotal_azn, discount_azn, total_azn, customer_name, customer_phone, delivery_address)
values ('00000000-0000-4000-8000-0000000002c1', '00000000-0000-4000-8000-0000000002a2', 'pending', 90, 0, 90, 'Aysel', '+994501112233', 'Baku');

insert into public.order_items (order_id, product_id, variant_id, quantity, product_price_snapshot, product_title_snapshot, line_total) values
  ('00000000-0000-4000-8000-0000000002c1', '00000000-0000-4000-8000-0000000002b0', '00000000-0000-4000-8000-0000000002b1', 2, 40, 'Tracked Item', 80),
  ('00000000-0000-4000-8000-0000000002c1', '00000000-0000-4000-8000-0000000002b0', '00000000-0000-4000-8000-0000000002b2', 1, 10, 'Service Item', 10);

-- S4: order 1 is an order placed before S4 (stock_taken_at_placement = true), whose 2 tracked units left stock at
-- checkout; decrement_order_stock is gone, so the online_sale it wrote is inserted here (on_hand becomes 8).
update public.orders set stock_taken_at_placement = true where id = '00000000-0000-4000-8000-0000000002c1';
insert into public.stock_movements (variant_id, quantity_delta, reason, reference_type, reference_id)
values ('00000000-0000-4000-8000-0000000002b1', -2, 'online_sale', 'order', '00000000-0000-4000-8000-0000000002c1');

-- Order 2: pending order to test full happy path to delivered and refused_at_delivery
insert into public.orders (id, user_id, status, subtotal_azn, discount_azn, delivery_fee_azn, total_azn, customer_name, customer_phone, delivery_address)
values
  ('00000000-0000-4000-8000-0000000002c2', '00000000-0000-4000-8000-0000000002a2', 'pending', 40, 0, null, 40, 'Rashad', '+994501112244', 'Baku'),
  ('00000000-0000-4000-8000-0000000002c3', '00000000-0000-4000-8000-0000000002a2', 'shipped', 40, 0, 5, 45, 'Leyla', '+994501112255', 'Baku');

insert into public.order_items (order_id, product_id, variant_id, quantity, product_price_snapshot, product_title_snapshot, line_total) values
  ('00000000-0000-4000-8000-0000000002c2', '00000000-0000-4000-8000-0000000002b0', '00000000-0000-4000-8000-0000000002b1', 1, 40, 'Tracked Item', 40),
  ('00000000-0000-4000-8000-0000000002c3', '00000000-0000-4000-8000-0000000002b0', '00000000-0000-4000-8000-0000000002b1', 1, 40, 'Tracked Item', 40);

-- Order 3 was placed before S4 too and its unit left at checkout. Order 2 is placed under S4 rules: its unit
-- leaves stock when a courier is assigned.
update public.orders set stock_taken_at_placement = true where id = '00000000-0000-4000-8000-0000000002c3';
insert into public.stock_movements (variant_id, quantity_delta, reason, reference_type, reference_id)
values ('00000000-0000-4000-8000-0000000002b1', -1, 'online_sale', 'order', '00000000-0000-4000-8000-0000000002c3');
-- on_hand is now 7 (10 - 2 - 1)

-- 1. Privilege check: anon and authenticated cannot execute set_order_status (S4: it takes refused lines too)
select is(has_function_privilege('anon', 'public.set_order_status(uuid, public.order_status, uuid, jsonb)', 'EXECUTE'), false,
  'anon cannot execute set_order_status');
select is(has_function_privilege('authenticated', 'public.set_order_status(uuid, public.order_status, uuid, jsonb)', 'EXECUTE'), false,
  'authenticated cannot execute set_order_status');
select is(has_function_privilege('service_role', 'public.set_order_status(uuid, public.order_status, uuid, jsonb)', 'EXECUTE'), true,
  'service_role can execute set_order_status');

set local role service_role;

-- 2. Missing order raises ST050
select throws_ok(
  $$select * from public.set_order_status('00000000-0000-4000-8000-0000000002ff'::uuid, 'cancelled'::public.order_status, '00000000-0000-4000-8000-0000000002a1'::uuid)$$,
  'ST050', null, 'missing order raises ST050'
);

-- 3. Null actor raises ST054
select throws_ok(
  $$select * from public.set_order_status('00000000-0000-4000-8000-0000000002c1'::uuid, 'cancelled'::public.order_status, null)$$,
  'ST054', null, 'null actor raises ST054'
);

-- 4. Cancelling order 1 restocks tracked variant (+2), skips non-tracked variant (no ST030), records actor_id and history
select results_eq(
  $$select old_status, new_status, restocked_count from public.set_order_status('00000000-0000-4000-8000-0000000002c1'::uuid, 'cancelled'::public.order_status, '00000000-0000-4000-8000-0000000002a1'::uuid)$$,
  $$values ('pending'::text, 'cancelled'::text, 1::integer)$$,
  'pending -> cancelled succeeds and restocks 1 tracked variant (skipping non-tracked)'
);

select is((select on_hand from public.product_variants where id = '00000000-0000-4000-8000-0000000002b1'),
  9::numeric(12,3), 'tracked variant on_hand restored from 7 to 9');

select results_eq(
  $$select quantity_delta, reason::text, actor_id, note from public.stock_movements where reference_type = 'order' and reference_id = '00000000-0000-4000-8000-0000000002c1' and reason = 'customer_return'$$,
  $$values (2::numeric(12,3), 'customer_return'::text, '00000000-0000-4000-8000-0000000002a1'::uuid, 'Order cancelled'::text)$$,
  'restock movement carries positive qty, customer_return reason, non-null actor_id, and note'
);

select results_eq(
  $$select old_status, new_status, changed_by from public.order_status_history where order_id = '00000000-0000-4000-8000-0000000002c1'$$,
  $$values ('pending'::text, 'cancelled'::text, '00000000-0000-4000-8000-0000000002a1'::uuid)$$,
  'order_status_history recorded atomically with actor'
);

-- 5. Repeat cancel or un-cancel raises ST052 and does NOT restock again
select throws_ok(
  $$select * from public.set_order_status('00000000-0000-4000-8000-0000000002c1'::uuid, 'cancelled'::public.order_status, '00000000-0000-4000-8000-0000000002a1'::uuid)$$,
  'ST052', null, 'second cancel of already cancelled order raises ST052'
);

select throws_ok(
  $$select * from public.set_order_status('00000000-0000-4000-8000-0000000002c1'::uuid, 'pending'::public.order_status, '00000000-0000-4000-8000-0000000002a1'::uuid)$$,
  'ST052', null, 'cancelled -> pending raises ST052'
);

select is((select on_hand from public.product_variants where id = '00000000-0000-4000-8000-0000000002b1'),
  9::numeric(12,3), 'on_hand unchanged after rejected repeat cancel and reopen');

-- 6. Order 2: skipping states is rejected; missing delivery fee before dispatch raises ST053
select throws_ok(
  $$select * from public.set_order_status('00000000-0000-4000-8000-0000000002c2'::uuid, 'shipped'::public.order_status, '00000000-0000-4000-8000-0000000002a1'::uuid)$$,
  'ST052', null, 'pending -> shipped skip raises ST052'
);

select lives_ok(
  $$select * from public.set_order_status('00000000-0000-4000-8000-0000000002c2'::uuid, 'phone_verified'::public.order_status, '00000000-0000-4000-8000-0000000002a1'::uuid)$$,
  'pending -> phone_verified succeeds'
);

select throws_ok(
  $$select * from public.set_order_status('00000000-0000-4000-8000-0000000002c2'::uuid, 'ready_for_dispatch'::public.order_status, '00000000-0000-4000-8000-0000000002a1'::uuid)$$,
  'ST053', null, 'phone_verified -> ready_for_dispatch without delivery fee raises ST053'
);

-- Set fee, complete delivery, then verify delivered is terminal (delivered -> cancelled raises ST052)
select public.set_order_delivery_fee('00000000-0000-4000-8000-0000000002a1'::uuid, '00000000-0000-4000-8000-0000000002c2'::uuid, 5);
select public.set_order_status('00000000-0000-4000-8000-0000000002c2'::uuid, 'ready_for_dispatch'::public.order_status, '00000000-0000-4000-8000-0000000002a1'::uuid);
select public.set_order_status('00000000-0000-4000-8000-0000000002c2'::uuid, 'shipped'::public.order_status, '00000000-0000-4000-8000-0000000002a1'::uuid);
select lives_ok(
  $$select * from public.set_order_status('00000000-0000-4000-8000-0000000002c2'::uuid, 'delivered'::public.order_status, '00000000-0000-4000-8000-0000000002a1'::uuid)$$,
  'shipped -> delivered succeeds'
);

select throws_ok(
  $$select * from public.set_order_status('00000000-0000-4000-8000-0000000002c2'::uuid, 'cancelled'::public.order_status, '00000000-0000-4000-8000-0000000002a1'::uuid)$$,
  'ST052', null, 'delivered -> cancelled raises ST052'
);

-- 7. Order 3 (placed before S4): shipped -> cancelled is refused, its restock would come before the goods (#497);
-- shipped -> refused_at_delivery restocks once
select throws_ok(
  $$select * from public.set_order_status('00000000-0000-4000-8000-0000000002c3'::uuid, 'cancelled'::public.order_status, '00000000-0000-4000-8000-0000000002a1'::uuid)$$,
  'DL045', null, 'shipped -> cancelled on an order placed before S4 raises DL045'
);

select results_eq(
  $$select old_status, new_status, restocked_count from public.set_order_status('00000000-0000-4000-8000-0000000002c3'::uuid, 'refused_at_delivery'::public.order_status, '00000000-0000-4000-8000-0000000002a1'::uuid)$$,
  $$values ('shipped'::text, 'refused_at_delivery'::text, 1::integer)$$,
  'shipped -> refused_at_delivery restocks 1 tracked variant'
);

-- S4: order 2's unit left at its courier assignment (9 to 8), so the refusal of order 3 brings it to 9, not 10.
select is((select on_hand from public.product_variants where id = '00000000-0000-4000-8000-0000000002b1'),
  9::numeric(12,3), 'tracked variant on_hand restored from 8 to 9 after refusal');

reset role;
select * from finish();
rollback;
