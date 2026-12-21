-- #499 (BR-20, AU-07): an item missing or damaged at packing. With the customer's yes and a reason, the lines of a
-- preparing or ready_for_dispatch order change (owner only); only the difference moves in stock, the units that left are
-- written off, the fee and total follow, and a raised total holds the order back until the customer agrees. Ids use the prefix 00000000-0000-4000-8000-000000499.
begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000499a01', 'pe-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000499a02', 'pe-seller@example.invalid'),
  ('00000000-0000-4000-8000-000000499a03', 'pe-buyer@example.invalid'),
  ('00000000-0000-4000-8000-000000499a04', 'pe-courier@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000499a01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-000000499a02';
update public.users set role = 'courier', store_role_id = null where id = '00000000-0000-4000-8000-000000499a04';
set local session_replication_role = origin;
insert into public.products (id, slug, price) values
  ('00000000-0000-4000-8000-000000499b00', 'pgtap-499-a', 10),
  ('00000000-0000-4000-8000-000000499b10', 'pgtap-499-b', 12);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-000000499b01', '00000000-0000-4000-8000-000000499b00', 'PE-499-A', 10, true, true),
  ('00000000-0000-4000-8000-000000499b11', '00000000-0000-4000-8000-000000499b10', 'PE-499-B', 12, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000000499b01', 1);
select public.set_opening_cost('00000000-0000-4000-8000-000000499b11', 2);
insert into public.stock_movements (variant_id, quantity_delta, reason) values
  ('00000000-0000-4000-8000-000000499b01', 50, 'manual_adjustment'),
  ('00000000-0000-4000-8000-000000499b11', 50, 'manual_adjustment');
select public.add_delivery_preset();
insert into public.store_settings (key, value) values ('delivery_preparing_step', 'true')
  on conflict (store_id, key) do update set value = excluded.value;
create function pg_temp.o(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000499c' || p_id)::uuid $$;
create function pg_temp.u(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000499a' || p_id)::uuid $$;
create function pg_temp.place(p_id uuid, p_qty int) returns uuid language sql as $$
  select public.place_order_with_delivery(p_id, pg_temp.u('03'), 'Buyer', '+994500004990', 'Nizami 9', 10 * p_qty, 0,
    10 * p_qty + 5,
    jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000000499b00',
      'variant_id', '00000000-0000-4000-8000-000000499b01', 'quantity', p_qty, 'product_price_snapshot', 10,
      'product_title_snapshot', 'A', 'line_total', 10 * p_qty)),
    'Bakı', (select id from public.delivery_methods where name = 'Bakı daxili' and store_id = public.default_store_id()),
    null, 5, null) $$;
create function pg_temp.st(p_id uuid, p_status text) returns void language sql as $$
  select null::void from public.set_order_status(p_id, p_status::public.order_status, pg_temp.u('01')) $$;
create function pg_temp.on_hand(p_v text) returns numeric language sql as $$
  select trim_scale(on_hand) from public.product_variants where id = ('00000000-0000-4000-8000-000000499b' || p_v)::uuid $$;
create function pg_temp.keep(p_order uuid, p_qty int) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('item_id', (select id from public.order_items where order_id = p_order), 'quantity', p_qty)) $$;
create function pg_temp.pack(p_order uuid, p_items jsonb, p_subtotal numeric, p_reason text, p_stock text) returns jsonb
language sql as $$
  select public.edit_packed_order(p_order, pg_temp.u('01'), p_items, p_subtotal, 0, false, 0, p_reason, p_stock) $$;

-- Order 01: two of A, ready for dispatch with a courier. 02 waits for confirmation. 03 is being prepared (three of A).
select pg_temp.place(pg_temp.o('01'), 2), pg_temp.place(pg_temp.o('02'), 1), pg_temp.place(pg_temp.o('03'), 3);
select pg_temp.st(pg_temp.o('01'), 'phone_verified');
select public.assign_order_courier(pg_temp.o('01'), pg_temp.u('04'), pg_temp.u('01'));
select pg_temp.st(pg_temp.o('03'), 'phone_verified');
select pg_temp.st(pg_temp.o('03'), 'preparing');

-- 1. Only through the packing step, only while packed, with a reason.
select is(pg_temp.on_hand('01'), 48::numeric, 'the ready order took its two units');
select throws_ok($$select public.edit_order(pg_temp.o('01'), pg_temp.u('02'), null, pg_temp.keep(pg_temp.o('01'), 1), 10, 0, false, null)$$,
  'OR001', null, 'the plain edit still refuses a ready order');
select throws_ok($$select set_config('app.packing_edit', pg_temp.o('03')::text, true),
    public.edit_order(pg_temp.o('01'), pg_temp.u('02'), null, pg_temp.keep(pg_temp.o('01'), 1), 10, 0, false, null)$$,
  'OR001', null, 'a packing flag set for another order does not open this one');
select throws_ok($$select pg_temp.pack(pg_temp.o('02'), pg_temp.keep(pg_temp.o('02'), 1), 10, 'x', 'missing')$$, 'OR001', null,
  'an order not yet packed uses the plain edit');
select throws_ok($$select pg_temp.pack(pg_temp.o('01'), pg_temp.keep(pg_temp.o('01'), 1), 10, '  ', 'missing')$$, 'OR017', null,
  'a change at packing needs a reason');
select throws_ok($$select pg_temp.pack(pg_temp.o('01'), pg_temp.keep(pg_temp.o('01'), 1), 10, repeat('x', 501), 'missing')$$,
  'OR017', null, 'of at most 500 characters');
select throws_ok($$select pg_temp.pack(pg_temp.o('01'), pg_temp.keep(pg_temp.o('01'), 1), 10, 'x', 'customer_change')$$, '22023',
  null, 'the stock reason is missing or damaged');
select throws_ok($$select public.edit_packed_order(pg_temp.o('01'), pg_temp.u('02'), pg_temp.keep(pg_temp.o('01'), 1), 10, 0, false, 0,
  'x', 'missing')$$, 'OR019', null, 'a seller does not change an order at packing: it writes stock off');
select throws_ok($$select pg_temp.pack(pg_temp.o('01'), null, 10, 'x', 'missing')$$, '22023', null, 'it changes lines');

-- 2. Ready order: one unit missing on the shelf.
select is(pg_temp.pack(pg_temp.o('01'), pg_temp.keep(pg_temp.o('01'), 1), 10, 'One unit not found', 'missing') - 'old_total',
  '{"status": "ready_for_dispatch", "new_total": 15.00, "delivery_fee": 5, "reconfirm": false}'::jsonb,
  'the line goes down to one; the total follows and asks nothing');
select is((select status::text from public.orders where id = pg_temp.o('01')), 'ready_for_dispatch', 'the order stays ready');
select is(pg_temp.on_hand('01'), 48::numeric, 'the stock does not change: the missing unit was never there');
select is((select sum(quantity_delta)::int from public.stock_movements
           where reference_id = pg_temp.o('01')::text and reason = 'damage_write_off' and note = 'lost: packing edit'), -1,
  'the missing unit is written off as lost');
select is((select sum(-quantity_delta)::int from public.stock_movements
           where reference_id = pg_temp.o('01')::text and reason in ('online_sale', 'customer_return')), 1,
  'the order holds one unit taken out');
select is((select count(*)::int from public.stock_movements
           where reference_id = pg_temp.o('01')::text and reason = 'online_sale'), 1,
  'only the difference moves: the kept unit is not taken out again');
select is((select smc.unit_cost from public.stock_movements sm join public.stock_movement_costs smc on smc.movement_id = sm.id
           where sm.reference_id = pg_temp.o('01')::text and sm.reason = 'customer_return' limit 1), 1.0000::numeric(12,4),
  'the units come back at the cost the line kept');

-- 3. Ready order: the customer takes B instead; the total goes up.
select is(pg_temp.pack(pg_temp.o('01'), jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000000499b10',
    'variant_id', '00000000-0000-4000-8000-000000499b11', 'quantity', 1, 'product_price_snapshot', 12,
    'product_title_snapshot', 'B', 'line_total', 12)), 12, 'A was broken, customer chose B', 'damaged')->'reconfirm',
  'true'::jsonb, 'a swap to a dearer item asks the customer again');
select is(pg_temp.on_hand('01'), 48::numeric, 'the broken A comes back and is written off as damaged');
select is(pg_temp.on_hand('11'), 49::numeric, 'B is taken out');
select is((select confirmed_total from public.orders where id = pg_temp.o('01')), 15.00::numeric(10,2),
  'the order keeps the total the customer agreed to');
select throws_ok($$select pg_temp.st(pg_temp.o('01'), 'shipped')$$, 'OR008', null,
  'the order does not leave before the customer agrees');
select throws_ok($$update public.orders set status = 'delivered' where id = pg_temp.o('01')$$, 'OR008', null,
  'nor is it handed over at the counter');
select null::jsonb from public.log_order_call(pg_temp.o('01'), pg_temp.u('02'), 'answered', false, 'ok with B');
select lives_ok($$select pg_temp.st(pg_temp.o('01'), 'shipped')$$, 'after the call it goes on its way');
select is((select changes->>'reason' from public.audit_log where action = 'packing_edit' and entity_id = pg_temp.o('01')
           order by created_at desc, (changes->>'new_total') desc limit 1), 'A was broken, customer chose B',
  'each change at packing is in the audit log with its reason');

-- 4. Preparing order: two units damaged; the holds follow.
select lives_ok($$select pg_temp.pack(pg_temp.o('03'), pg_temp.keep(pg_temp.o('03'), 1), 10, 'Two broken', 'damaged')$$,
  'a preparing order changes too');
select is((select sum(r.quantity)::int from public.reservations r join public.order_items oi on oi.id = r.order_item_id
           where oi.order_id = pg_temp.o('03') and r.status = 'active'), 1, 'it holds one unit now');
select is(pg_temp.on_hand('01'), 46::numeric, 'the two damaged units are written off');

-- 5. Not once the goods went out with a courier.
select pg_temp.place(pg_temp.o('04'), 1);
select pg_temp.st(pg_temp.o('04'), 'phone_verified');
select public.assign_order_courier(pg_temp.o('04'), pg_temp.u('04'), pg_temp.u('01'));
select pg_temp.st(pg_temp.o('04'), 'shipped');
select null::jsonb from public.record_delivery_attempt(pg_temp.o('04'), 'not_home', pg_temp.u('04'), null, null);
select null from public.redeliver_order(pg_temp.o('04'), pg_temp.u('02'));
select throws_ok($$select pg_temp.pack(pg_temp.o('04'), pg_temp.keep(pg_temp.o('04'), 1), 10, 'x', 'missing')$$, 'OR018', null,
  'an order sent out again after a failed attempt is not changed');

-- 6. The step is for the server.
select is(has_function_privilege('authenticated',
  'public.edit_packed_order(uuid, uuid, jsonb, numeric, numeric, boolean, numeric, text, text)', 'EXECUTE'), false,
  'a signed-in user cannot call edit_packed_order');
select is(has_function_privilege('store_api',
  'public.edit_packed_order(uuid, uuid, jsonb, numeric, numeric, boolean, numeric, text, text)', 'EXECUTE'), true,
  'the server can');

select * from finish();
rollback;
