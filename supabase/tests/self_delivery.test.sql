-- #494 (FR-02, FR-04, BR-11, BR-12, Q-12, E-08, E-09): the owner or a seller carries an own-courier order. Ids use the prefix
-- 00000000-0000-4000-8000-000000494. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(36);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000494a01', 'sd-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000494a02', 'sd-seller@example.invalid'),
  ('00000000-0000-4000-8000-000000494a03', 'sd-buyer@example.invalid'),
  ('00000000-0000-4000-8000-000000494a04', 'sd-courier@example.invalid'),
  ('00000000-0000-4000-8000-000000494a05', 'sd-buyer2@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000494a01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-000000494a02';
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000494b00', 'pgtap-494-self', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000000494b01', '00000000-0000-4000-8000-000000494b00', 'SD-494', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000000494b01', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000000494b01', 50, 'manual_adjustment');
select public.add_delivery_preset();
create function pg_temp.o(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000494c' || p_id)::uuid $$;
create function pg_temp.u(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000494a' || p_id)::uuid $$;
create function pg_temp.place(p_id uuid, p_buyer text) returns uuid language sql as $$
  select public.place_order_with_delivery(p_id, pg_temp.u(p_buyer), 'Buyer', '+994500004940', 'Nizami 4', 10, 0, 15,
    jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000000494b00',
      'variant_id', '00000000-0000-4000-8000-000000494b01', 'quantity', 1, 'product_price_snapshot', 10,
      'product_title_snapshot', 'SD', 'line_total', 10)),
    'Bakı', (select id from public.delivery_methods where name = 'Bakı daxili' and store_id = public.default_store_id()),
    null, 5, null) $$;
create function pg_temp.st(p_id uuid, p_status text) returns void language sql as $$
  select null::void from public.set_order_status(p_id, p_status::public.order_status, pg_temp.u('01')) $$;
create function pg_temp.carrier(p_id uuid) returns text language sql as $$
  select row(o.status, o.carrier_user_id, o.courier_id)::text from public.orders o where o.id = p_id $$;
-- Three orders for buyer 03, three for buyer 05 (a buyer holds at most 3 pending orders).
select pg_temp.place(pg_temp.o(n), '03') from (values ('01'), ('02'), ('03')) v(n);
select pg_temp.st(pg_temp.o(n), 'phone_verified') from (values ('01'), ('02'), ('03')) v(n);
select pg_temp.place(pg_temp.o(n), '05') from (values ('04'), ('05'), ('06')) v(n);
select pg_temp.st(pg_temp.o(n), 'phone_verified') from (values ('04'), ('05'), ('06')) v(n);
select pg_temp.place(pg_temp.o('07'), '03');
select pg_temp.st(pg_temp.o('07'), 'phone_verified');
select pg_temp.place(pg_temp.o('08'), '05');
select pg_temp.st(pg_temp.o('08'), 'phone_verified');
select public.start_cash_box('{"100":1}', pg_temp.u('01'));
create function pg_temp.settle_ids(p_who text) returns setof uuid language sql as $$
  select (e ->> 'order_id')::uuid from jsonb_array_elements(public.courier_orders_to_settle(pg_temp.u(p_who), pg_temp.u('01'))) e $$;

-- 1. A store with no courier: the seller carries the order and records the payment.
select ok(public.self_delivery_enabled(public.default_store_id()), 'unset, self-delivery is on in a store with no courier');
select is(public.assign_order_carrier(pg_temp.o('01'), pg_temp.u('02'), pg_temp.u('02')) - 'old_carrier_id' - 'old_courier_id',
  jsonb_build_object('old_status', 'phone_verified', 'new_status', 'ready_for_dispatch', 'carrier_id', pg_temp.u('02'),
    'carrier_role', 'staff'),
  'the seller says "I will deliver it myself" and the order is ready');
select is(pg_temp.carrier(pg_temp.o('01')), row('ready_for_dispatch', pg_temp.u('02'), null::uuid)::text,
  'the seller carries it; it has no courier');
select lives_ok($$select pg_temp.st(pg_temp.o('01'), 'shipped')$$, 'the seller takes it on the way');
select throws_ok($$select * from public.set_self_delivered(pg_temp.o('01'), 'cheque', pg_temp.u('02'))$$, 'ST146', null,
  'the customer pays cash or card');
select throws_ok($$select * from public.set_self_delivered(pg_temp.o('01'), 'cash', pg_temp.u('04'))$$, 'ST120', null,
  'only the owner or a seller records it');
select is((select new_status from public.set_self_delivered(pg_temp.o('01'), 'cash', pg_temp.u('02'))), 'delivered',
  'the seller hands it over to the customer, paid in cash');
select is((select count(*)::int from public.pickup_payments where order_id = pg_temp.o('01')), 0,
  'Q-12: a seller''s cash is not in the cash box yet');
select results_eq($$select (e ->> 'order_id')::uuid, (e ->> 'due')::numeric
  from jsonb_array_elements(public.courier_orders_to_settle(pg_temp.u('02'), pg_temp.u('01'))) e$$,
  $$values ('00000000-0000-4000-8000-000000494c01'::uuid, 15.00::numeric)$$,
  'Q-12: the seller settles that cash like a courier');
select is(public.record_courier_handover(pg_temp.u('02'), jsonb_build_array(jsonb_build_object('order_id', pg_temp.o('01'),
  'method', 'cash')), 15, null, null, pg_temp.u('02')) ->> 'status', 'waiting_owner',
  'the seller hands the cash over and it waits for the owner, as a courier''s does');

-- 2. The owner carries one and is paid by card; a courier order and a pickup order are not self-delivered.
select public.assign_order_carrier(pg_temp.o('02'), pg_temp.u('01'), pg_temp.u('01'));
select pg_temp.st(pg_temp.o('02'), 'shipped');
select throws_ok($$select pg_temp.st(pg_temp.o('02'), 'delivered')$$, 'ST147', null,
  'a plain delivered step cannot skip the payment of an order the owner carried');
select lives_ok($$select * from public.set_self_delivered(pg_temp.o('02'), 'card', pg_temp.u('01'))$$,
  'the owner hands one over, paid by card');
select results_eq($$select method, amount from public.pickup_payments where order_id = pg_temp.o('02')$$,
  $$values ('card'::text, 15.00::numeric)$$, 'the owner''s card payment is recorded at once');
select is((public.cash_box_totals(public.default_store_id()) ->> 'pickup_cash')::numeric, 0.00,
  'a card payment is not cash in the box');
-- A line the customer refused lowers what they pay and comes back, as on a courier's delivery.
select public.assign_order_carrier(pg_temp.o('07'), pg_temp.u('01'), pg_temp.u('01'));
select pg_temp.st(pg_temp.o('07'), 'shipped');
select lives_ok($$select * from public.set_self_delivered(pg_temp.o('07'), 'cash', pg_temp.u('01'),
  jsonb_build_array(jsonb_build_object('item_id', (select id from public.order_items where order_id = pg_temp.o('07')),
    'quantity', 1)))$$, 'the owner hands one over with a refused line');
select results_eq($$select amount from public.pickup_payments where order_id = pg_temp.o('07')$$,
  $$values (5.00::numeric)$$, 'the customer pays the fee only; the refused 10.00 line is not counted as cash');
select is((select count(*)::int from public.order_courier_events where order_id = pg_temp.o('07') and kind = 'out'), 1,
  'the refused line is recorded as coming back');
-- 5.00 paid by transfer and the 10.00 line refused: nothing is left to pay, and the owner can still hand it over.
select null::jsonb from public.record_order_transfer(pg_temp.o('08'), pg_temp.u('01'), 5);
select public.assign_order_carrier(pg_temp.o('08'), pg_temp.u('01'), pg_temp.u('01'));
select pg_temp.st(pg_temp.o('08'), 'shipped');
select lives_ok($$select * from public.set_self_delivered(pg_temp.o('08'), 'cash', pg_temp.u('01'),
  jsonb_build_array(jsonb_build_object('item_id', (select id from public.order_items where order_id = pg_temp.o('08')),
    'quantity', 1)))$$, 'the owner hands over an order whose refused line leaves nothing to pay');

-- 3. DL023 is on the way out, not at ready: an own-courier order with nobody to carry it cannot be shipped.
select lives_ok($$select pg_temp.st(pg_temp.o('03'), 'ready_for_dispatch')$$, 'an own-courier order may be ready with nobody to carry it yet');
select throws_ok($$select pg_temp.st(pg_temp.o('03'), 'shipped')$$, 'DL023', null,
  'but it does not go on the way without someone to carry it');

-- 4. The owner turns self-delivery off; a courier joins.
insert into public.store_settings (key, value) values ('delivery_self_delivery', 'false');
set local session_replication_role = replica;
update public.users set role = 'courier', store_role_id = null where id = pg_temp.u('04');
set local session_replication_role = origin;
delete from public.store_settings where key = 'delivery_self_delivery';
select ok(not public.self_delivery_enabled(public.default_store_id()), 'unset, self-delivery is off in a store with a courier (Q-10)');
insert into public.store_settings (key, value) values ('delivery_self_delivery', 'false');
select is((select count(*)::int from pg_temp.settle_ids('04') i where i in (pg_temp.o('01'), pg_temp.o('02'), pg_temp.o('07'))), 0,
  'a courier is never offered an order the owner or a seller carried');
select throws_ok($$select public.assign_order_carrier(pg_temp.o('03'), pg_temp.u('02'), pg_temp.u('02'))$$, 'DL027', null,
  'with self-delivery off a seller cannot carry the order');
select throws_ok($$select public.assign_order_courier(pg_temp.o('03'), pg_temp.u('02'), pg_temp.u('01'))$$, 'DL020', null,
  'assign_order_courier still takes only a courier');
select lives_ok($$select public.assign_order_courier(pg_temp.o('03'), pg_temp.u('04'), pg_temp.u('01'))$$,
  'a courier can still be given the order');
select is(pg_temp.carrier(pg_temp.o('03')), row('ready_for_dispatch', pg_temp.u('04'), pg_temp.u('04'))::text,
  'a courier carries it as courier and carrier');

-- 5. A service or post method takes no person.
set local session_replication_role = replica;
update public.orders set delivery_kind = 'external' where id = pg_temp.o('04');
set local session_replication_role = origin;
select throws_ok($$select public.assign_order_carrier(pg_temp.o('04'), pg_temp.u('04'), pg_temp.u('01'))$$, 'DL026', null,
  'an order a service carries takes no courier');
set local session_replication_role = replica;
update public.orders set status = 'shipped' where id = pg_temp.o('04');
set local session_replication_role = origin;
select throws_ok($$select pg_temp.st(pg_temp.o('04'), 'delivered')$$, 'DL029', null,
  'a service order with money to collect is not delivered: nobody would record the cash');
set local session_replication_role = replica;
update public.orders set status = 'delivered' where id = pg_temp.o('04');
insert into public.order_status_history (order_id, old_status, new_status, changed_at)
values (pg_temp.o('04'), 'shipped', 'delivered', now());
set local session_replication_role = origin;
select is((select count(*)::int from pg_temp.settle_ids('04') i where i = pg_temp.o('04')), 0,
  'a delivered service order is no courier''s cash to settle');

-- 6. E-09: the store's only courier leaves while an own-courier order waits; self-delivery turns back on.
select pg_temp.st(pg_temp.o('05'), 'ready_for_dispatch');
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = pg_temp.u('04');
select is((select value from public.store_settings where key = 'delivery_self_delivery'), 'true',
  'the last courier leaving with orders waiting turns self-delivery back on');
select is(pg_temp.carrier(pg_temp.o('03')), row('ready_for_dispatch', null::uuid, null::uuid)::text,
  'the courier who left no longer carries their open order');
select is((select count(*)::int from public.audit_log where action = 'self_delivery_auto_on'
           and entity_id = pg_temp.u('04')), 1, 'E-09: the owner is told in the inbox');

-- 7. E-08: a seller who leaves with an order on the way sends it back to ready_for_dispatch with nobody carrying it.
select public.assign_order_carrier(pg_temp.o('06'), pg_temp.u('02'), pg_temp.u('01'));
select pg_temp.st(pg_temp.o('06'), 'shipped');
update public.users set role = 'customer', store_role_id = null where id = pg_temp.u('02');
select is(pg_temp.carrier(pg_temp.o('06')), row('ready_for_dispatch', null::uuid, null::uuid)::text,
  'E-08: the order on the way goes back to ready_for_dispatch and nobody carries it');
select is((select count(*)::int from public.order_status_history where order_id = pg_temp.o('06')
           and old_status = 'shipped' and new_status = 'ready_for_dispatch'), 1, 'E-08: the step back is in the history');
select is((select carrier_user_id from public.orders where id = pg_temp.o('01')), pg_temp.u('02'),
  'a delivered order keeps who carried it');

-- 8. A courier written straight to courier_id becomes the carrier.
update public.users set role = 'courier', store_role_id = null where id = pg_temp.u('04');
update public.orders set courier_id = pg_temp.u('04') where id = pg_temp.o('05');
select is(pg_temp.carrier(pg_temp.o('05')), row('ready_for_dispatch', pg_temp.u('04'), pg_temp.u('04'))::text,
  'trg_orders_carrier_sync keeps the courier as the carrier');

select * from finish();
rollback;
