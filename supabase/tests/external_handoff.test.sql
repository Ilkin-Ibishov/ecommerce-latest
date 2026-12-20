-- #495 (FR-03, BR-13, BR-14, Q-01, E-10): service (Bolt, Wolt) and post orders are handed over with the service named,
-- post with its tracking number, prepaid only, and the shop's cost kept for the margin report. Ids use the prefix
-- 00000000-0000-4000-8000-000000495. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000495a01', 'ex-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000495a02', 'ex-buyer@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000495a01';
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000495b00', 'pgtap-495-ext', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000000495b01', '00000000-0000-4000-8000-000000495b00', 'EX-495', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000000495b01', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000000495b01', 50, 'manual_adjustment');
select public.add_delivery_preset();
-- The city method becomes a service method with Wolt as its default service, before any order uses it.
update public.delivery_methods set kind = 'external', default_carrier_name = 'Wolt'
where name = 'Bakı daxili' and store_id = public.default_store_id();
create function pg_temp.o(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000495c' || p_id)::uuid $$;
create function pg_temp.u(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000495a' || p_id)::uuid $$;
create function pg_temp.place(p_id uuid) returns uuid language sql as $$
  select public.place_order_with_delivery(p_id, pg_temp.u('02'), 'Buyer', '+994500004950', 'Nizami 5', 10, 0, 15,
    jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000000495b00',
      'variant_id', '00000000-0000-4000-8000-000000495b01', 'quantity', 1, 'product_price_snapshot', 10,
      'product_title_snapshot', 'EX', 'line_total', 10)),
    'Bakı', (select id from public.delivery_methods where name = 'Bakı daxili' and store_id = public.default_store_id()),
    null, 5, null) $$;
create function pg_temp.st(p_id uuid, p_status text) returns void language sql as $$
  select null::void from public.set_order_status(p_id, p_status::public.order_status, pg_temp.u('01')) $$;
select pg_temp.place(pg_temp.o(n)) from (values ('01'), ('02'), ('03')) v(n);
select pg_temp.st(pg_temp.o(n), 'phone_verified') from (values ('01'), ('02'), ('03')) v(n);
select pg_temp.st(pg_temp.o(n), 'ready_for_dispatch') from (values ('01'), ('02'), ('03')) v(n);
select pg_temp.place(pg_temp.o('04'));
select pg_temp.st(pg_temp.o('04'), 'phone_verified');
select pg_temp.st(pg_temp.o('04'), 'ready_for_dispatch');
-- Order 02 goes by post; order 03 is an own-courier order.
set local session_replication_role = replica;
update public.orders set delivery_kind = 'post' where id in (pg_temp.o('02'), pg_temp.o('04'));
update public.orders set delivery_kind = 'own_courier' where id = pg_temp.o('03');
set local session_replication_role = origin;

select is((select delivery_kind from public.orders where id = pg_temp.o('01')), 'external',
  'an order placed with a service method is a service order');
select is((select row(status, courier_id)::text from public.orders where id = pg_temp.o('01')),
  row('ready_for_dispatch', null::uuid)::text, 'a service order is ready without a courier');
select throws_ok($$select pg_temp.st(pg_temp.o('01'), 'shipped')$$, 'DL024', null,
  'a service order does not go on the way without the service named');
select throws_ok($$select * from public.hand_order_to_carrier(pg_temp.o('01'), pg_temp.u('01'), 'Bolt', null, 4.50)$$,
  'DL029', null, 'an unpaid service order is not handed over (prepaid by transfer only)');
select throws_ok($$select * from public.hand_order_to_carrier(pg_temp.o('01'), pg_temp.u('01'), 'Bolt', null, -1)$$,
  '22023', null, 'the cost paid to the service is not negative');
select null::jsonb from public.record_order_transfer(pg_temp.o('01'), pg_temp.u('01'), 15);
select results_eq($$select old_status, new_status from public.hand_order_to_carrier(pg_temp.o('01'), pg_temp.u('01'), '  ', null, 4.50)$$,
  $$values ('ready_for_dispatch'::text, 'shipped'::text)$$, 'a paid service order is handed over');
select is((select row(carrier_name, tracking_ref)::text from public.orders where id = pg_temp.o('01')),
  row('Wolt', null::text)::text, 'with the method''s default service when none is named');
select results_eq($$select carrier_name, cost_azn from public.order_carrier_handoffs where order_id = pg_temp.o('01')$$,
  $$values ('Wolt'::text, 4.50::numeric)$$, 'the hand-over and what the shop paid are kept apart from the order');
select lives_ok($$select pg_temp.st(pg_temp.o('01'), 'delivered')$$, 'staff record that the service delivered it');

-- Post: the tracking number is required, and an unpaid post order does not go either.
select throws_ok($$select * from public.hand_order_to_carrier(pg_temp.o('04'), pg_temp.u('01'), 'Azərpoçt', 'RR999AZ', 2)$$,
  'DL029', null, 'an unpaid post order is not handed over (prepaid by transfer only)');
select null::jsonb from public.record_order_transfer(pg_temp.o('02'), pg_temp.u('01'), 15);
select throws_ok($$select * from public.hand_order_to_carrier(pg_temp.o('02'), pg_temp.u('01'), 'Azərpoçt', '', 3)$$,
  'DL025', null, 'a post order needs its tracking number');
select lives_ok($$select * from public.hand_order_to_carrier(pg_temp.o('02'), pg_temp.u('01'), 'Azərpoçt', 'RR123456789AZ', 3)$$,
  'a post order goes with its tracking number');
select is((select tracking_ref from public.orders where id = pg_temp.o('02')), 'RR123456789AZ', 'the tracking number is kept');
-- A failed attempt and a second trip: both trips and both costs stay.
select public.record_delivery_attempt(pg_temp.o('02'), 'not_home', pg_temp.u('01'), null, null);
select public.redeliver_order(pg_temp.o('02'), pg_temp.u('01'));
select lives_ok($$select * from public.hand_order_to_carrier(pg_temp.o('02'), pg_temp.u('01'), 'Azərpoçt', 'RR22AZ', 2)$$,
  'the post order goes again after a failed attempt');
select is((select count(*)::int from public.order_carrier_handoffs where order_id = pg_temp.o('02')), 2,
  'each trip is its own hand-over; the first one is not overwritten');
select throws_ok($$update public.order_carrier_handoffs set cost_azn = 0 where order_id = pg_temp.o('02')$$, 'ST148', null,
  'a hand-over is written once and never changed');

-- Only service and post orders are handed over this way.
select throws_ok($$select * from public.hand_order_to_carrier(pg_temp.o('03'), pg_temp.u('01'), 'Bolt', null, 1)$$,
  'DL031', null, 'an own-courier order is not handed to a service');

-- BR-14: the margin report's service cost.
select is(public.delivery_service_cost(now() - interval '1 day', now() + interval '1 day'), 9.50::numeric,
  'what the shop paid services in the period, apart from the delivery fee');
select is(public.delivery_service_cost(now() + interval '1 day', now() + interval '2 days'), 0::numeric,
  'nothing outside the period');

-- The cost is the shop's: a customer reading their own orders does not see it.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000495a02","role":"authenticated"}';
select is((select count(*)::int from public.order_carrier_handoffs), 0, 'a customer cannot read what the shop paid the service');
reset role;

select * from finish();
rollback;
