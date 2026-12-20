-- #496 (FR-05, FR-06, BR-15, Q-11, E-12): failed delivery attempts, redelivery, the attempt limit and the cancel after a
-- failed attempt. Ids use the prefix 00000000-0000-4000-8000-000000496. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(36);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000496a01', 'da-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000496a02', 'da-seller@example.invalid'),
  ('00000000-0000-4000-8000-000000496a03', 'da-buyer@example.invalid'),
  ('00000000-0000-4000-8000-000000496a04', 'da-courier@example.invalid'),
  ('00000000-0000-4000-8000-000000496a05', 'da-courier2@example.invalid'),
  ('00000000-0000-4000-8000-000000496a06', 'da-buyer2@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000496a01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-000000496a02';
update public.users set role = 'courier', store_role_id = null where id in ('00000000-0000-4000-8000-000000496a04', '00000000-0000-4000-8000-000000496a05');
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000496b00', 'pgtap-496-attempts', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000000496b01', '00000000-0000-4000-8000-000000496b00', 'DA-496', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000000496b01', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000000496b01', 50, 'manual_adjustment');
select public.add_delivery_preset();
create function pg_temp.o(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000496c' || p_id)::uuid $$;
create function pg_temp.u(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000496a' || p_id)::uuid $$;
create function pg_temp.place(p_id uuid, p_buyer text) returns uuid language sql as $$
  select public.place_order_with_delivery(p_id, pg_temp.u(p_buyer), 'Buyer', '+994500004960', 'Nizami 6', 10, 0, 15,
    jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000000496b00',
      'variant_id', '00000000-0000-4000-8000-000000496b01', 'quantity', 1, 'product_price_snapshot', 10,
      'product_title_snapshot', 'DA', 'line_total', 10)),
    'Bakı', (select id from public.delivery_methods where name = 'Bakı daxili' and store_id = public.default_store_id()),
    null, 5, null) $$;
create function pg_temp.st(p_id uuid, p_status text) returns void language sql as $$
  select null::void from public.set_order_status(p_id, p_status::public.order_status, pg_temp.u('01')) $$;
create function pg_temp.status(p_id uuid) returns text language sql as $$
  select status::text from public.orders where id = p_id $$;
create function pg_temp.fail(p_id uuid, p_who text) returns integer language sql as $$
  select (public.record_delivery_attempt(p_id, 'no_answer', pg_temp.u(p_who), null, null) ->> 'attempt_no')::integer $$;
create function pg_temp.redeliver(p_id uuid, p_who text) returns void language sql as $$
  select null::void from public.redeliver_order(p_id, pg_temp.u(p_who)) $$;
-- Orders 01 to 03 for buyer 03, 04 for buyer 06; all confirmed and on the way with courier 04.
select pg_temp.place(pg_temp.o(n), '03') from (values ('01'), ('02'), ('03')) v(n);
select pg_temp.place(pg_temp.o('04'), '06');
select pg_temp.st(pg_temp.o(n), 'phone_verified') from (values ('01'), ('02'), ('03'), ('04')) v(n);
select null::jsonb from public.record_order_transfer(pg_temp.o('02'), pg_temp.u('01'), 15);
select null::jsonb from public.record_order_transfer(pg_temp.o('03'), pg_temp.u('01'), 3);
select null::jsonb from public.record_order_transfer(pg_temp.o('04'), pg_temp.u('01'), 15);
select public.assign_order_courier(pg_temp.o(n), pg_temp.u('04'), pg_temp.u('01')) from (values ('01'), ('02'), ('03'), ('04')) v(n);
select pg_temp.st(pg_temp.o(n), 'shipped') from (values ('01'), ('02'), ('03'), ('04')) v(n);
create temp table da_stock as select (select on_hand from public.product_variants where id = '00000000-0000-4000-8000-000000496b01') as on_hand,
  (select count(*) from public.stock_movements where reference_id = '00000000-0000-4000-8000-000000496c01') as moves;

-- 1. A failed attempt goes through its own step, with a reason.
select throws_ok($$select pg_temp.st(pg_temp.o('01'), 'delivery_failed')$$, 'DL032', null,
  'a bare status change to delivery_failed is refused: the attempt needs its reason');
select throws_ok($$select public.record_delivery_attempt(pg_temp.o('01'), 'not_home', pg_temp.u('05'), null, null)$$, 'DL030', null,
  'another courier cannot record it');
select throws_ok($$select public.record_delivery_attempt(pg_temp.o('01'), 'lost', pg_temp.u('04'), null, null)$$, 'DL035', null,
  'the reason is one of the list');
select throws_ok($$select public.record_delivery_attempt(pg_temp.o('01'), 'other', pg_temp.u('04'), '  ', null)$$, 'DL035', null,
  '"other" needs a note');
select throws_ok($$select public.record_delivery_attempt(pg_temp.o('01'), 'not_home', pg_temp.u('04'), null, current_date - 2)$$,
  'DL036', null, 'the next day is not in the past');
select is(public.record_delivery_attempt(pg_temp.o('01'), 'customer_rescheduled', pg_temp.u('04'), 'after 6 pm',
  ((now() AT TIME ZONE 'Asia/Baku')::date + 1)),
  jsonb_build_object('attempt_no', 1, 'max_attempts', 3), 'the courier records the first attempt; the limit is 3 by default');
select is(pg_temp.status(pg_temp.o('01')), 'delivery_failed', 'the order is delivery_failed');
select results_eq($$select attempt_no, reason, note, actor_id, next_delivery_date from public.order_delivery_attempts
  where order_id = pg_temp.o('01')$$,
  $$values (1, 'customer_rescheduled'::text, 'after 6 pm'::text, '00000000-0000-4000-8000-000000496a04'::uuid,
            (now() AT TIME ZONE 'Asia/Baku')::date + 1)$$, 'the attempt keeps its reason, note, next day and who recorded it');
select is((select next_delivery_date from public.orders where id = pg_temp.o('01')), (now() AT TIME ZONE 'Asia/Baku')::date + 1,
  'the order shows the day agreed');
select is((select row((select on_hand from public.product_variants where id = '00000000-0000-4000-8000-000000496b01'),
  (select count(*) from public.stock_movements where reference_id = '00000000-0000-4000-8000-000000496c01'))::text),
  (select row(on_hand, moves)::text from da_stock), 'a failed attempt moves no stock');
select throws_ok($$update public.order_delivery_attempts set reason = 'other' where order_id = pg_temp.o('01')$$, 'ST149', null,
  'an attempt is written once and never changed');

-- 2. Redelivery, and the attempt limit (BR-15).
select throws_ok($$select pg_temp.st(pg_temp.o('01'), 'ready_for_dispatch')$$, 'DL032', null,
  'a bare status change cannot skip the redelivery step');
select throws_ok($$select pg_temp.redeliver(pg_temp.o('01'), '04')$$, 'DL037', null, 'a courier does not resend an order');
select lives_ok($$select pg_temp.redeliver(pg_temp.o('01'), '02')$$, 'a seller sends it again without re-creating it');
select is(pg_temp.status(pg_temp.o('01')), 'ready_for_dispatch', 'it is ready for dispatch again');
select pg_temp.st(pg_temp.o('01'), 'shipped');
select is(pg_temp.fail(pg_temp.o('01'), '02'), 2, 'a seller records the second attempt');
select pg_temp.redeliver(pg_temp.o('01'), '02');
select pg_temp.st(pg_temp.o('01'), 'shipped');
select is(pg_temp.fail(pg_temp.o('01'), '01'), 3, 'the owner records the third');
select throws_ok($$select pg_temp.redeliver(pg_temp.o('01'), '02')$$, 'DL033', null,
  'after three attempts a seller cannot send it again');
select lives_ok($$select pg_temp.redeliver(pg_temp.o('01'), '01')$$, 'the owner can; nothing cancels by itself');
select pg_temp.st(pg_temp.o('01'), 'shipped');
select is(pg_temp.fail(pg_temp.o('01'), '04'), 4, 'E-12: the count keeps going');
insert into public.store_settings (key, value) values ('delivery_max_attempts', '5');
select lives_ok($$select pg_temp.redeliver(pg_temp.o('01'), '02')$$, 'with the limit set to 5, a seller may send the fourth again');

-- 3. Q-11: the cancel after a failed attempt.
select pg_temp.fail(pg_temp.o(n), '04') from (values ('02'), ('03'), ('04')) v(n);
select throws_ok($$select pg_temp.st(pg_temp.o('02'), 'cancelled')$$, 'DL032', null,
  'a bare cancel cannot skip who caused it');
select throws_ok($$select public.cancel_failed_delivery(pg_temp.o('02'), 'customer', pg_temp.u('02'), null)$$, 'DL037', null,
  'only the owner cancels');
select is(public.cancel_failed_delivery(pg_temp.o('02'), 'customer', pg_temp.u('01'), 'not home three times'),
  jsonb_build_object('fault', 'customer', 'paid_by_transfer', 15.00, 'kept_fee', 5.00, 'refund_due', 10.00),
  'the customer caused it: the paid 5.00 fee is kept and the goods'' 10.00 is refunded');
select is(public.cancel_failed_delivery(pg_temp.o('03'), 'customer', pg_temp.u('01'), null) ->> 'refund_due', '0.00',
  'a fee is kept only up to what was paid (3.00 paid, nothing to refund)');
select is(public.cancel_failed_delivery(pg_temp.o('04'), 'shop', pg_temp.u('01'), null),
  jsonb_build_object('fault', 'shop', 'paid_by_transfer', 15.00, 'kept_fee', 0, 'refund_due', 15.00),
  'the shop caused it: everything paid is refunded');

-- 3b. Review: the money stays in line with the cancel's record.
select throws_ok($$insert into public.customer_returns (source, order_id, order_method, status, refund_total, created_by,
  payload_hash, request_key, return_number) values ('order', pg_temp.o('02'), 'card_to_card', 'needs_owner', 10.01,
  pg_temp.u('01'), 'h496', 'k496-1', 9496001)$$, 'ST168', null,
  'a transfer back cannot refund the fee kept for the customer''s fault');
select lives_ok($$insert into public.customer_returns (source, order_id, order_method, status, refund_total, created_by,
  payload_hash, request_key, return_number) values ('order', pg_temp.o('02'), 'card_to_card', 'needs_owner', 10.00,
  pg_temp.u('01'), 'h496', 'k496-2', 9496002)$$, 'the 10.00 due back can be transferred');
select throws_ok($$insert into public.customer_returns (source, order_id, order_method, status, refund_total, created_by,
  payload_hash, request_key, return_number) values ('order', pg_temp.o('02'), 'card_to_card', 'needs_owner', 0.01,
  pg_temp.u('01'), 'h496', 'k496-3', 9496003)$$, 'ST168', null, 'and nothing more after it');
select throws_ok($$select public.void_order_transfer(pg_temp.o('02'), (select id from public.order_transfers
  where order_id = pg_temp.o('02')), pg_temp.u('01'), 'typed by mistake')$$, 'DL038', null,
  'a transfer the refund was worked out from is not voided afterwards');
-- A transfer voided before the cancel does not count as paid.
select pg_temp.place(pg_temp.o('05'), '06');
select pg_temp.st(pg_temp.o('05'), 'phone_verified');
select null::jsonb from public.record_order_transfer(pg_temp.o('05'), pg_temp.u('01'), 15);
select null::jsonb from public.void_order_transfer(pg_temp.o('05'), (select id from public.order_transfers
  where order_id = pg_temp.o('05')), pg_temp.u('01'), 'typed twice');
select null::jsonb from public.record_order_transfer(pg_temp.o('05'), pg_temp.u('01'), 10);
select public.assign_order_courier(pg_temp.o('05'), pg_temp.u('04'), pg_temp.u('01'));
select pg_temp.st(pg_temp.o('05'), 'shipped');
select throws_ok($$select public.record_delivery_attempt(pg_temp.o('05'), 'not_home', pg_temp.u('04'), null,
  (now() AT TIME ZONE 'Asia/Baku')::date + 31)$$, 'DL036', null, 'the next day is at most 30 days ahead');
select throws_ok($$select public.redeliver_order(pg_temp.o('05'), pg_temp.u('02'))$$, 'DL034', null,
  'an order on its way is not sent out again');
select throws_ok($$select public.cancel_failed_delivery(pg_temp.o('05'), 'shop', pg_temp.u('01'), null)$$, 'DL034', null,
  'an order with no failed attempt is not cancelled this way');
select pg_temp.fail(pg_temp.o('05'), '04');
select is(public.cancel_failed_delivery(pg_temp.o('05'), 'customer', pg_temp.u('01'), null),
  jsonb_build_object('fault', 'customer', 'paid_by_transfer', 10.00, 'kept_fee', 5.00, 'refund_due', 5.00),
  'only the transfer still standing counts as paid');
select throws_ok($$select public.record_delivery_attempt(pg_temp.o('05'), 'not_home', pg_temp.u('04'), null, null)$$, 'DL034', null,
  'a cancelled order takes no attempt');

-- 4. A customer reading their orders does not read the attempts or the cancels.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000496a03","role":"authenticated"}';
select is((select count(*)::int from public.order_delivery_attempts) + (select count(*)::int from public.order_failed_cancels), 0,
  'a customer reads neither the attempts nor the refund decision');
reset role;

select * from finish();
rollback;
