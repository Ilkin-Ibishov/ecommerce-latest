-- #497 (FR-07, BR-16): the owner cancels an order on its way with a reason; the goods come back to stock only when the
-- shop receives them; every cancel records its reason and who made it. Ids use the prefix 00000000-0000-4000-8000-000000497.
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000497a01', 'cw-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000497a02', 'cw-seller@example.invalid'),
  ('00000000-0000-4000-8000-000000497a03', 'cw-buyer@example.invalid'),
  ('00000000-0000-4000-8000-000000497a04', 'cw-courier@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000497a01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-000000497a02';
update public.users set role = 'courier', store_role_id = null where id = '00000000-0000-4000-8000-000000497a04';
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000497b00', 'pgtap-497-cancel', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000000497b01', '00000000-0000-4000-8000-000000497b00', 'CW-497', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000000497b01', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000000497b01', 50, 'manual_adjustment');
select public.add_delivery_preset();
create function pg_temp.o(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000497c' || p_id)::uuid $$;
create function pg_temp.u(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000497a' || p_id)::uuid $$;
create function pg_temp.place(p_id uuid) returns uuid language sql as $$
  select public.place_order_with_delivery(p_id, pg_temp.u('03'), 'Buyer', '+994500004970', 'Nizami 7', 10, 0, 15,
    jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000000497b00',
      'variant_id', '00000000-0000-4000-8000-000000497b01', 'quantity', 1, 'product_price_snapshot', 10,
      'product_title_snapshot', 'CW', 'line_total', 10)),
    'Bakı', (select id from public.delivery_methods where name = 'Bakı daxili' and store_id = public.default_store_id()),
    null, 5, null) $$;
create function pg_temp.st(p_id uuid, p_status text, p_who text) returns void language sql as $$
  select null::void from public.set_order_status(p_id, p_status::public.order_status, pg_temp.u(p_who)) $$;
create function pg_temp.on_hand() returns numeric language sql as $$
  select on_hand from public.product_variants where id = '00000000-0000-4000-8000-000000497b01' $$;
create function pg_temp.why(p_id uuid) returns text language sql as $$
  select coalesce((select coalesce(reason, '-') || ' / ' || cancelled_by_role from public.order_cancellations
                   where order_id = p_id), 'no row') $$;
-- Order 01 goes on its way; 02 and 03 wait for confirmation; 04 fails a delivery attempt.
select pg_temp.place(pg_temp.o(n)) from (values ('01'), ('02'), ('03')) v(n);
select pg_temp.st(pg_temp.o('01'), 'phone_verified', '01');
select public.assign_order_courier(pg_temp.o('01'), pg_temp.u('04'), pg_temp.u('01'));
select pg_temp.st(pg_temp.o('01'), 'shipped', '01');
create temp table cw_stock as select pg_temp.on_hand() as on_hand;

-- 1. Who may cancel an order on its way, and with what.
select throws_ok($$select public.cancel_order(pg_temp.o('01'), pg_temp.u('02'), 'customer changed their mind')$$, 'DL044', null,
  'a seller cannot cancel');
select throws_ok($$select set_config('app.cancel_reason', 'by hand', true), pg_temp.st(pg_temp.o('01'), 'cancelled', '02')$$,
  'DL044', null, 'not through the plain status change either');
select throws_ok($$select pg_temp.st(pg_temp.o('01'), 'cancelled', '01')$$, 'DL039', null,
  'the owner needs a reason to cancel an order on its way');
select throws_ok($$select public.cancel_order(pg_temp.o('01'), pg_temp.u('01'), '   ')$$, 'DL039', null, 'a blank reason is no reason');
select throws_ok($$select public.cancel_order(pg_temp.o('01'), pg_temp.u('01'), repeat('x', 501))$$, 'DL039', null,
  'a reason is at most 500 characters');
select results_eq($$select old_status, new_status from public.cancel_order(pg_temp.o('01'), pg_temp.u('01'), ' Customer refused on the phone ')$$,
  $$values ('shipped'::text, 'cancelled'::text)$$, 'the owner cancels it with a reason');
select is(pg_temp.why(pg_temp.o('01')), 'Customer refused on the phone / owner', 'the order keeps the reason and who cancelled it');

-- 2. The goods are with the courier until the shop receives them.
select is(pg_temp.on_hand(), (select on_hand from cw_stock), 'nothing goes back to stock at the cancel');
select is((select sum(quantity)::int from public.order_courier_events where order_id = pg_temp.o('01') and kind = 'out'), 1,
  'the unit is marked as out with the courier');
select lives_ok($$select public.receive_courier_units((select id from public.order_items where order_id = pg_temp.o('01')), 1,
  pg_temp.u('02'))$$, 'a seller receives it at the shop');
select is(pg_temp.on_hand(), (select on_hand from cw_stock) + 1, 'and then it is back in stock');

-- 3. Every cancel records who made it; the reason when one is given.
select lives_ok($$select public.cancel_order(pg_temp.o('02'), pg_temp.u('01'), 'Duplicate order')$$, 'a cancel before confirmation');
select is(pg_temp.why(pg_temp.o('02')), 'Duplicate order / owner', 'keeps its reason too');
select set_config('app.cancel_order', pg_temp.o('01')::text, true), set_config('app.cancel_reason', 'stale', true);
select pg_temp.st(pg_temp.o('03'), 'cancelled', '01');
select is(pg_temp.why(pg_temp.o('03')), '- / owner', 'a plain cancel records who; a reason set for another order is not used');
select pg_temp.place(pg_temp.o('04'));
select pg_temp.st(pg_temp.o('04'), 'phone_verified', '01');
select public.assign_order_courier(pg_temp.o('04'), pg_temp.u('04'), pg_temp.u('01'));
select pg_temp.st(pg_temp.o('04'), 'shipped', '01');
select null::jsonb from public.record_delivery_attempt(pg_temp.o('04'), 'not_home', pg_temp.u('04'), null, null);
select null::jsonb from public.cancel_failed_delivery(pg_temp.o('04'), 'customer', pg_temp.u('01'), null);
select is(pg_temp.why(pg_temp.o('04')), 'Failed delivery: customer / owner', 'a cancel after a failed attempt says whose fault it was');
select throws_ok($$select public.cancel_order(pg_temp.o('04'), pg_temp.u('01'), 'again')$$, 'ST052', null,
  'a cancelled order is not cancelled twice');
select throws_ok($$update public.order_cancellations set reason = 'changed' where order_id = pg_temp.o('04')$$, 'ST154', null,
  'a cancel record is written once and never changed');
select pg_temp.place(pg_temp.o('05'));
select pg_temp.st(pg_temp.o('05'), 'phone_verified', '01');
select public.assign_order_courier(pg_temp.o('05'), pg_temp.u('04'), pg_temp.u('01'));
select pg_temp.st(pg_temp.o('05'), 'shipped', '01');
select null::jsonb from public.record_delivery_attempt(pg_temp.o('05'), 'no_answer', pg_temp.u('04'), null, null);
select throws_ok($$select public.cancel_order(pg_temp.o('05'), pg_temp.u('01'), 'tired of waiting')$$, 'DL032', null,
  'an order after a failed attempt is cancelled with who caused it, not here');

-- 4. The step is for the owner and the server, not for a signed-in customer.
select is(has_function_privilege('authenticated', 'public.cancel_order(uuid, uuid, text)', 'EXECUTE'), false,
  'a signed-in user cannot call cancel_order');
select is(has_function_privilege('store_api', 'public.cancel_order(uuid, uuid, text)', 'EXECUTE'), true,
  'the server can');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000497a03","role":"authenticated"}';
select is((select count(*)::int from public.order_cancellations), 0, 'a customer does not read why their order was cancelled');
reset role;

select * from finish();
rollback;
