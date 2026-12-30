-- Slice S7 (docs/archive/tasks/s7-till-close.md): the cash box start and expected cash (AC 1-3), blind count and close
-- (AC 4-9), cash movements and resent requests (AC 10-11), deposit methods (AC 12) and the courier hand-over
-- (AC 13-17). Fixed id prefix 00000000-0000-4000-8000-0000000e7...; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(122);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000e7a01', 's7-owner@example.invalid'),
  ('00000000-0000-4000-8000-0000000e7a02', 's7-seller@example.invalid'),
  ('00000000-0000-4000-8000-0000000e7a03', 's7-courier@example.invalid'),
  ('00000000-0000-4000-8000-0000000e7a04', 's7-courier2@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000e7a01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000e7a02';
update public.users set role = 'courier', store_role_id = null
where id in ('00000000-0000-4000-8000-0000000e7a03', '00000000-0000-4000-8000-0000000e7a04');
set local session_replication_role = origin;

insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000e7b00', 'pgtap-s7-till', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-0000000e7b0' || n)::uuid, '00000000-0000-4000-8000-0000000e7b00',
       'S7-V' || n, 10, n = 1, true
from generate_series(1, 2) n;
select public.set_opening_cost(('00000000-0000-4000-8000-0000000e7b0' || n)::uuid, 5, false) from generate_series(1, 2) n;
select public.set_variant_stock_safe(('00000000-0000-4000-8000-0000000e7b0' || n)::uuid, 1000,
  '00000000-0000-4000-8000-0000000e7a01') from generate_series(1, 2) n;
insert into public.counter_customers (id, name, phone, debt_limit, created_by) values
  ('00000000-0000-4000-8000-0000000e7c01', 'Cavid', '+994501117001', 500, '00000000-0000-4000-8000-0000000e7a01');

create temp table s7 (k text primary key, v jsonb);
create function pg_temp.owner() returns uuid language sql as $$ select '00000000-0000-4000-8000-0000000e7a01'::uuid $$;
create function pg_temp.seller() returns uuid language sql as $$ select '00000000-0000-4000-8000-0000000e7a02'::uuid $$;
create function pg_temp.courier() returns uuid language sql as $$ select '00000000-0000-4000-8000-0000000e7a03'::uuid $$;
create function pg_temp.k(p text) returns jsonb language sql as $$ select v from s7 where k = p $$;
create function pg_temp.keep(p text, p_v jsonb) returns jsonb language sql as $$
  insert into s7 values (p, p_v) on conflict (k) do update set v = excluded.v returning v $$;
create function pg_temp.expected() returns numeric language sql as $$
  select (public.cash_box_state(pg_temp.owner()) ->> 'expected')::numeric $$;
create function pg_temp.period() returns uuid language sql as $$
  select (public.cash_box_state(pg_temp.owner()) ->> 'period_close_id')::uuid $$;
-- A till sale of q units of v1 at 10 with the given payment legs (and optional customer).
create function pg_temp.sell(p_id uuid, p_user uuid, p_q int, p_payments jsonb, p_customer uuid) returns jsonb
language sql as $$
  select public.post_counter_sale(jsonb_build_object(
    'id', p_id, 'sold_at', now(), 'payment_method', 'cash', 'note', null,
    'displayed_total', p_q * 10, 'bundle_discount', 0, 'owner_discount', 0, 'total_amount', p_q * 10,
    'payments', p_payments, 'customer_id', p_customer,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1,
      'variant_id', '00000000-0000-4000-8000-0000000e7b01'::uuid, 'quantity', p_q,
      'charged_unit_price', 10, 'bundle_id', null, 'net_line_total', p_q * 10))),
    'h-' || p_id, p_user) $$;
create function pg_temp.balance() returns numeric language sql as $$
  select balance from public.courier_cash_debts(public.default_store_id()) where courier_id = pg_temp.courier() $$;

-- AC 1: start.
select is((public.cash_box_state(pg_temp.owner()) ->> 'started')::boolean, false, 'AC 1: a new store has no cash box');
select throws_ok($$select public.start_cash_box('{"100":1}', pg_temp.seller())$$, 'RB001', null,
  'AC 1: a seller cannot start the box');
select throws_ok($$select public.start_cash_box('{"100":1}', pg_temp.courier())$$, 'RB001', null,
  'AC 1: a courier cannot start the box');
select throws_ok($$select public.cash_box_state(pg_temp.courier())$$, 'RB001', null, 'AC 9: a courier sees no box');
select is(pg_temp.sell('00000000-0000-4000-8000-0000000e7d01', pg_temp.owner(), 4,
  '[{"method":"cash","amount":40}]', null) ->> 'status', 'posted', 'a cash sale before the start');
select is((public.start_cash_box('{"100":1}', pg_temp.owner()) ->> 'counted_amount')::numeric, 100.00,
  'AC 1: the owner starts the box with a counted amount');
select throws_ok($$select public.start_cash_box('{"100":1}', pg_temp.owner())$$, 'ST121', null,
  'AC 1: the box starts once');
select is(pg_temp.expected(), 100.00, 'AC 1: money before the start never counts');

-- AC 2: what enters expected cash.
select is(pg_temp.sell('00000000-0000-4000-8000-0000000e7d02', pg_temp.seller(), 4,
  '[{"method":"cash","amount":30},{"method":"card","amount":10}]', null) ->> 'status', 'posted', 'a split sale');
select is(pg_temp.expected(), 130.00, 'AC 2: only the cash leg of a sale counts');
select is(pg_temp.sell('00000000-0000-4000-8000-0000000e7d03', pg_temp.owner(), 3,
  '[{"method":"debt","amount":30}]', '00000000-0000-4000-8000-0000000e7c01') ->> 'status', 'posted', 'a debt sale');
select is(pg_temp.expected(), 130.00, 'AC 2: a debt leg never counts');
select pg_temp.keep('rep1', public.record_counter_debt_entry('00000000-0000-4000-8000-0000000e7c01', 'repayment', 15,
  'cash', null, pg_temp.owner(), '00000000-0000-4000-8000-0000000e7e01'));
select is(pg_temp.expected(), 145.00, 'AC 2: a cash repayment counts');

-- AC 11: the same repayment sent twice records once.
select is(public.record_counter_debt_entry('00000000-0000-4000-8000-0000000e7c01', 'repayment', 15, 'cash', null,
  pg_temp.owner(), '00000000-0000-4000-8000-0000000e7e01') ->> 'entry_id', pg_temp.k('rep1') ->> 'entry_id',
  'AC 11: a resent repayment returns the first entry');
select is((select count(*)::int from public.counter_debt_entries where customer_id = '00000000-0000-4000-8000-0000000e7c01'),
  1, 'AC 11: one entry only');
select throws_ok($$select public.record_counter_debt_entry('00000000-0000-4000-8000-0000000e7c01', 'repayment', 5,
  'cash', null, pg_temp.owner(), '00000000-0000-4000-8000-0000000e7e01')$$, 'ST086', null,
  'AC 11: the key with another amount is refused');
select is(pg_temp.expected(), 145.00, 'AC 11: expected cash counts it once');

select lives_ok($$select public.record_counter_debt_entry('00000000-0000-4000-8000-0000000e7c01', 'repayment', 5,
  'card', null, pg_temp.owner())$$, 'a card repayment');
select is(pg_temp.expected(), 145.00, 'AC 2: a card repayment never counts');
select lives_ok($$select public.reverse_counter_debt_entry((pg_temp.k('rep1') ->> 'entry_id')::uuid, 'typed twice',
  pg_temp.owner())$$, 'the cash repayment is reversed');
select is(pg_temp.expected(), 130.00, 'AC 2: a reversed cash repayment leaves expected cash');

-- AC 12: deposits by method.
select pg_temp.keep('res', public.create_reservation('00000000-0000-4000-8000-0000000e7b02', 1, 'Leyla',
  '+994501117002', 50, 20, 'deposit', null, null, pg_temp.owner(), null, 'card'));
select is(pg_temp.expected(), 130.00, 'AC 12: a card deposit never counts');
select lives_ok($$select public.record_reservation_payment((pg_temp.k('res') ->> 'id')::uuid, 5, pg_temp.owner(), 'cash')$$,
  'a cash deposit payment');
select is(pg_temp.expected(), 135.00, 'AC 12: a cash deposit counts');
select results_eq($$select method, amount from public.reservation_payments
  where reservation_id = (pg_temp.k('res') ->> 'id')::uuid order by amount$$,
  $$values ('cash'::text, 5.00::numeric), ('card'::text, 20.00::numeric)$$, 'AC 12: each deposit keeps its method');
select throws_ok($$select public.record_reservation_payment((pg_temp.k('res') ->> 'id')::uuid, 5, pg_temp.owner(), 'debt')$$,
  'ST018', null, 'AC 12: a deposit method must be cash, card or card_to_card');
select lives_ok($$select public.record_reservation_payment((pg_temp.k('res') ->> 'id')::uuid, 1, pg_temp.owner())$$,
  'AC 12: an old call without a method');
select is((select method from public.reservation_payments where reservation_id = (pg_temp.k('res') ->> 'id')::uuid
  and amount = 1), 'cash', 'AC 12: an old call records cash');
select is(pg_temp.expected(), 136.00, 'AC 12: and counts it');

-- AC 10-11: cash movements.
select pg_temp.keep('top', public.record_cash_movement('top_up', 50, 'change for the till', pg_temp.owner(), null,
  '00000000-0000-4000-8000-0000000e7e02', pg_temp.seller()));
select is(pg_temp.expected(), 186.00, 'AC 10: a seller records a top-up');
select is(public.record_cash_movement('top_up', 50, 'change for the till', pg_temp.owner(), null,
  '00000000-0000-4000-8000-0000000e7e02', pg_temp.seller()) ->> 'id', pg_temp.k('top') ->> 'id',
  'AC 11: a resent movement returns the first one');
select is(pg_temp.expected(), 186.00, 'AC 11: and counts once');
select pg_temp.keep('take', public.record_cash_movement('owner_take_out', 30, 'to the bank', pg_temp.owner(), null,
  null, pg_temp.owner()));
select is(pg_temp.expected(), 156.00, 'AC 10: an owner take-out leaves expected cash');
select throws_ok($$select public.reverse_cash_movement((pg_temp.k('take') ->> 'id')::uuid, 'mistake', pg_temp.seller())$$,
  'RB001', null, 'AC 10: a seller cannot reverse a movement');
select throws_ok($$select public.reverse_cash_movement((pg_temp.k('take') ->> 'id')::uuid, ' ', pg_temp.owner())$$,
  'ST140', null, 'AC 10: a reversal needs a reason');
select pg_temp.keep('rev', public.reverse_cash_movement((pg_temp.k('take') ->> 'id')::uuid, 'typed by mistake',
  pg_temp.owner()));
select is(pg_temp.expected(), 186.00, 'AC 10: a reversed take-out is undone');
select throws_ok($$select public.reverse_cash_movement((pg_temp.k('take') ->> 'id')::uuid, 'again', pg_temp.owner())$$,
  'ST140', null, 'AC 10: a movement is reversed once');
select throws_ok($$select public.reverse_cash_movement((pg_temp.k('rev') ->> 'id')::uuid, 'again', pg_temp.owner())$$,
  'ST140', null, 'AC 10: a reversal is never reversed');
select throws_ok($$select public.record_cash_movement('top_up', 10, ' ', pg_temp.owner(), null, null, pg_temp.owner())$$,
  'ST129', null, 'AC 10: a movement needs a reason');
select throws_ok($$select public.record_cash_movement('top_up', 10, 'x', null, null, null, pg_temp.owner())$$,
  'ST129', null, 'AC 10: a movement needs the person');
select throws_ok($$select public.record_cash_movement('top_up', 0.001, 'x', pg_temp.owner(), null, null, pg_temp.owner())$$,
  'ST129', null, 'AC 10: an amount has at most two decimals');
select throws_ok($$select public.record_cash_movement('expense', 10, 'x', pg_temp.owner(), null, null, pg_temp.owner())$$,
  'ST129', null, 'AC 10: only the listed kinds');
select throws_ok($$select public.record_cash_movement('top_up', 10, 'x', pg_temp.owner(), null, null, pg_temp.courier())$$,
  'RB001', null, 'AC 10: a courier records no movement');
select throws_ok($$select public.record_cash_movement('deposit_refund', 5, 'x', pg_temp.owner(), null, null, pg_temp.owner())$$,
  'ST129', null, 'AC 10: a deposit refund names its hold');
select throws_ok($$select public.record_cash_movement('deposit_refund', 1, 'gave back', pg_temp.owner(),
  (pg_temp.k('res') ->> 'id')::uuid, null, pg_temp.owner())$$, 'ST129', null,
  'AC 10: an active hold''s deposit is not paid back (pick-up would still credit it)');
select lives_ok($$update public.reservations set status = 'released', released_at = now(), released_by = pg_temp.owner()
  where id = (pg_temp.k('res') ->> 'id')::uuid$$, 'the hold is released');
select throws_ok($$select public.record_cash_movement('deposit_refund', 7, 'gave back', pg_temp.owner(),
  (pg_temp.k('res') ->> 'id')::uuid, null, pg_temp.owner())$$, 'ST129', null,
  'AC 10: a deposit refund pays back at most the cash part');
select lives_ok($$select public.record_cash_movement('deposit_refund', 6, 'gave back', pg_temp.owner(),
  (pg_temp.k('res') ->> 'id')::uuid, null, pg_temp.owner())$$, 'AC 10: the cash part is paid back');
select is(pg_temp.expected(), 180.00, 'AC 10: a deposit refund leaves expected cash');
select throws_ok($$update public.cash_movements set reason = 'x' where id = (pg_temp.k('top') ->> 'id')::uuid$$,
  'ST144', null, 'AC 10: a movement is never edited');

-- AC 2: a void after the sale takes its cash out.
select lives_ok($$select public.void_counter_sale('00000000-0000-4000-8000-0000000e7d02', 'wrong item', pg_temp.owner())$$,
  'the split sale is voided');
select is(pg_temp.expected(), 150.00, 'AC 2: a voided sale''s cash leaves expected cash');

-- AC 4-9: blind count and close.
select is(public.cash_box_state(pg_temp.seller()) ? 'expected', false, 'AC 5: a seller sees no expected cash before counting');
select throws_ok($$select public.record_cash_count('{"7":1}', pg_temp.seller())$$, 'ST122', null,
  'AC 4: an unknown denomination is refused');
select throws_ok($$select public.record_cash_count('{"100":-1}', pg_temp.seller())$$, 'ST122', null,
  'AC 4: a negative count is refused');
select throws_ok($$select public.record_cash_count('{"100":1.5}', pg_temp.seller())$$, 'ST122', null,
  'AC 4: a count is a whole number');
select throws_ok($$select public.record_cash_count('{"100":"1"}', pg_temp.seller())$$, 'ST122', null,
  'AC 4: a count is a number');
select throws_ok($$select public.record_cash_count('{"100":1}', pg_temp.courier())$$, 'RB001', null,
  'AC 9: a courier cannot count');
select throws_ok(format('select public.close_cash_box(%L, 100, %L, %L, %L)', pg_temp.period(), pg_temp.owner(), 'x',
  pg_temp.seller()), 'ST123', null, 'AC 6: no close before a count');
select pg_temp.keep('c1', public.record_cash_count('{"100":1,"20":2,"0.50":0}', pg_temp.seller()));
select results_eq($$select (pg_temp.k('c1') ->> 'counted_amount')::numeric, (pg_temp.k('c1') ->> 'expected_amount')::numeric,
  (pg_temp.k('c1') ->> 'difference')::numeric, pg_temp.k('c1') -> 'counts'$$,
  $$values (140.00::numeric, 150.00::numeric, -10.00::numeric, '{"20":2,"100":1}'::jsonb)$$,
  'AC 5: the count''s answer gives expected cash and the difference');
select throws_ok(format('select public.close_cash_box(%L, 100, %L, %L, %L)', pg_temp.period(), pg_temp.owner(), 'short',
  pg_temp.seller()), 'ST123', null, 'AC 6: a difference needs a second count');
select lives_ok($$select public.record_cash_count('{"100":1,"20":2}', pg_temp.seller())$$, 'the seller counts again');
select throws_ok(format('select public.close_cash_box(%L, 100, %L, null, %L)', pg_temp.period(), pg_temp.owner(),
  pg_temp.seller()), 'ST124', null, 'AC 6: a difference needs a reason');
select throws_ok(format('select public.close_cash_box(%L, 150, %L, %L, %L)', pg_temp.period(), pg_temp.owner(), 'short',
  pg_temp.seller()), 'ST125', null, 'AC 7: the kept amount is at most the count');
select throws_ok(format('select public.close_cash_box(%L, 100, null, %L, %L)', pg_temp.period(), 'short',
  pg_temp.seller()), 'ST126', null, 'AC 7: the rest needs who took it');
select throws_ok(format('select public.close_cash_box(%L, 100, %L, %L, %L)', pg_temp.period(), pg_temp.courier(), 'short',
  pg_temp.seller()), 'ST126', null, 'AC 7: the owner or a seller takes the rest');
select throws_ok(format('select public.close_cash_box(%L, 100, %L, %L, %L)', gen_random_uuid(), pg_temp.owner(), 'short',
  pg_temp.seller()), 'ST128', null, 'AC 9: a close of another period is refused');
select pg_temp.keep('p1', to_jsonb(pg_temp.period()));
select pg_temp.keep('close1', public.close_cash_box(pg_temp.period(), 100, pg_temp.owner(), 'short by ten',
  pg_temp.seller()));
select results_eq($$select (pg_temp.k('close1') ->> 'expected_amount')::numeric, (pg_temp.k('close1') ->> 'difference')::numeric,
  (pg_temp.k('close1') ->> 'taken_out_amount')::numeric, (pg_temp.k('close1') ->> 'needs_owner')::boolean$$,
  $$values (150.00::numeric, -10.00::numeric, 40.00::numeric, true)$$,
  'AC 6-8: the close keeps the difference, the rest taken out, and waits for the owner');
select throws_ok(format('select public.close_cash_box(%L, 100, %L, %L, %L)', pg_temp.k('p1') #>> '{}', pg_temp.owner(),
  'short', pg_temp.seller()), 'ST128', null, 'AC 9: the period closes once');
select is(pg_temp.expected(), 100.00, 'AC 7: the next period opens with the kept amount');
select throws_ok($$update public.cash_closes set reason = 'x' where id = (pg_temp.k('close1') ->> 'id')::uuid$$,
  'ST144', null, 'AC 8: a close is never edited');
select throws_ok($$delete from public.cash_counts where id = (pg_temp.k('c1') ->> 'id')::uuid$$,
  'ST144', null, 'AC 4: a count is never deleted');
select throws_ok($$select public.approve_cash_close((pg_temp.k('close1') ->> 'id')::uuid, null, pg_temp.seller())$$,
  'RB001', null, 'AC 8: a seller cannot approve');
select is(public.approve_cash_close((pg_temp.k('close1') ->> 'id')::uuid, 'seen', pg_temp.owner()) ->> 'approval_note',
  'seen', 'AC 8: the owner approves with a note');
select throws_ok($$select public.approve_cash_close((pg_temp.k('close1') ->> 'id')::uuid, null, pg_temp.owner())$$,
  'ST127', null, 'AC 8: a close is approved once');
select lives_ok($$select public.record_cash_count('{"50":1,"20":2,"5":1}', pg_temp.seller())$$, 'a seller count of 95');
select lives_ok($$select public.record_cash_count('{"50":1,"20":2,"5":1}', pg_temp.seller())$$, 'and again');
select is((public.close_cash_box(pg_temp.period(), 95, null, 'five short', pg_temp.seller()) ->> 'needs_owner')::boolean,
  false, 'AC 8: exactly 5.00 does not wait for the owner');
select lives_ok($$select public.record_cash_count('{"50":1,"20":2,"5":1}', pg_temp.owner())$$, 'the owner counts 95');
select is(public.close_cash_box(pg_temp.period(), 95, null, null, pg_temp.owner()) ->> 'difference', '0.00',
  'AC 6: no difference needs no recount or reason');
select lives_ok($$select public.record_cash_count('{"50":1,"20":1,"10":1,"5":1}', pg_temp.seller())$$,
  'a seller counts 85 against 95');
select lives_ok($$select public.record_cash_count('{"50":1,"20":2,"5":1}', pg_temp.seller())$$,
  'and, having seen the gap, counts 95');
select pg_temp.keep('close3', public.close_cash_box(pg_temp.period(), 95, null, null, pg_temp.seller()));
select results_eq($$select (pg_temp.k('close3') ->> 'difference')::numeric,
  (pg_temp.k('close3') ->> 'first_difference')::numeric, (pg_temp.k('close3') ->> 'needs_owner')::boolean$$,
  $$values (0.00::numeric, -10.00::numeric, true)$$,
  'AC 8: a first count over 5 AZN off still goes to the owner after a matching recount');

-- AC 13-17: courier hand-over. Orders 1 and 2 delivered now, 3 delivered before the start, 4 still shipped.
insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, status, subtotal_azn, discount_azn,
  delivery_fee_azn, total_azn) values
  ('00000000-0000-4000-8000-0000000e7f01', pg_temp.owner(), 'A', '+994501117011', 'Baku', 'delivered', 60, 0, 0, 60),
  ('00000000-0000-4000-8000-0000000e7f02', pg_temp.owner(), 'B', '+994501117012', 'Baku', 'delivered', 40, 0, 0, 40),
  ('00000000-0000-4000-8000-0000000e7f03', pg_temp.owner(), 'C', '+994501117013', 'Baku', 'delivered', 30, 0, 0, 30),
  ('00000000-0000-4000-8000-0000000e7f04', pg_temp.owner(), 'D', '+994501117014', 'Baku', 'shipped', 20, 0, 0, 20);
insert into public.order_status_history (order_id, old_status, new_status, changed_at) values
  ('00000000-0000-4000-8000-0000000e7f01', 'shipped', 'delivered', now()),
  ('00000000-0000-4000-8000-0000000e7f02', 'shipped', 'delivered', now()),
  ('00000000-0000-4000-8000-0000000e7f03', 'shipped', 'delivered', now() - interval '1 day');
insert into public.order_items (id, order_id, product_title_snapshot, product_price_snapshot, quantity, line_total)
values ('00000000-0000-4000-8000-0000000e7f12', '00000000-0000-4000-8000-0000000e7f02', 'Lamp', 20, 2, 40);
-- Order 5 was carried by the second courier (S10's courier_id); order 6 was a pickup at the shop.
insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, status, subtotal_azn, discount_azn,
  delivery_fee_azn, total_azn, courier_id, is_pickup) values
  ('00000000-0000-4000-8000-0000000e7f05', pg_temp.owner(), 'E', '+994501117015', 'Baku', 'delivered', 25, 0, 0, 25,
   '00000000-0000-4000-8000-0000000e7a04', false),
  ('00000000-0000-4000-8000-0000000e7f06', pg_temp.owner(), 'F', '+994501117016', 'Baku', 'delivered', 15, 0, 0, 15,
   null, true);
insert into public.order_status_history (order_id, old_status, new_status, changed_at) values
  ('00000000-0000-4000-8000-0000000e7f05', 'shipped', 'delivered', now()),
  ('00000000-0000-4000-8000-0000000e7f06', 'courier_assigned', 'delivered', now());
-- One of the two lamps was refused at delivery: it is with the courier, not paid.
insert into public.order_courier_events (order_id, item_id, kind, quantity, actor_id)
values ('00000000-0000-4000-8000-0000000e7f02', '00000000-0000-4000-8000-0000000e7f12', 'out', 1, pg_temp.owner());

select results_eq($$select (e ->> 'order_id')::uuid, (e ->> 'due')::numeric
  from jsonb_array_elements(public.courier_orders_to_settle(pg_temp.courier(), pg_temp.seller())) e order by 1$$,
  $$values ('00000000-0000-4000-8000-0000000e7f01'::uuid, 60.00::numeric),
           ('00000000-0000-4000-8000-0000000e7f02'::uuid, 20.00::numeric)$$,
  'AC 13: delivered since the start, with what is due less refused lines');
select results_eq($$select (e ->> 'total')::numeric, (e ->> 'orders')::int
  from jsonb_array_elements(public.courier_held_summary(pg_temp.seller())) e
  where (e ->> 'courier_id')::uuid = pg_temp.courier()$$,
  $$values (80.00::numeric, 2)$$,
  'the held summary adds up the same hand-over list');
select throws_ok($$select public.courier_held_summary(pg_temp.courier())$$, 'RB001', null,
  'the held summary needs counter.view');
-- Another store's courier with a delivered, unpaid order. Written directly: only the store filter keeps them out.
set local session_replication_role = replica;
insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000e70b0', 'pgtap-s7-other');
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000e7a05', 's7-other-courier@example.invalid');
insert into public.users (id, role, store_id)
values ('00000000-0000-4000-8000-0000000e7a05', 'courier', '00000000-0000-4000-8000-0000000e70b0')
on conflict (id) do update set role = excluded.role, store_id = excluded.store_id, store_role_id = null;
insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, status, subtotal_azn, discount_azn,
  delivery_fee_azn, total_azn, courier_id, store_id) values
  ('00000000-0000-4000-8000-0000000e7f07', '00000000-0000-4000-8000-0000000e7a05', 'G', '+994501117017', 'Baku',
   'delivered', 99, 0, 0, 99, '00000000-0000-4000-8000-0000000e7a05', '00000000-0000-4000-8000-0000000e70b0');
set local session_replication_role = origin;
select is((select count(*)::int from jsonb_array_elements(public.courier_held_summary(pg_temp.seller())) e
  where e ->> 'courier_id' = '00000000-0000-4000-8000-0000000e7a05'), 0,
  'another store''s courier debts are not in the summary');
select throws_ok($$select public.courier_orders_to_settle(pg_temp.owner(), pg_temp.owner())$$, 'ST141', null,
  'AC 14: only a courier hands over (or, since #494, a seller who carried orders)');
select is(public.courier_orders_to_settle(pg_temp.seller(), pg_temp.owner()), '[]'::jsonb,
  '#494: a seller who carried nothing has nothing to hand over');
select results_eq($$select (e ->> 'order_id')::uuid
  from jsonb_array_elements(public.courier_orders_to_settle('00000000-0000-4000-8000-0000000e7a04', pg_temp.owner())) e
  order by 1$$,
  $$values ('00000000-0000-4000-8000-0000000e7f01'::uuid), ('00000000-0000-4000-8000-0000000e7f02'::uuid),
           ('00000000-0000-4000-8000-0000000e7f05'::uuid)$$,
  'AC 13: a courier settles their own orders and those with no courier, never a pickup');
select throws_ok($$select public.record_courier_handover(pg_temp.courier(),
  '[{"order_id":"00000000-0000-4000-8000-0000000e7f05","method":"cash"}]', 25, null, null, pg_temp.owner())$$,
  'ST141', null, 'AC 13: an order carried by another courier is refused');
select throws_ok($$select public.record_courier_handover(pg_temp.courier(),
  '[{"order_id":"00000000-0000-4000-8000-0000000e7f06","method":"cash"}]', 15, null, null, pg_temp.owner())$$,
  'ST141', null, 'AC 13: a pickup order is not a courier''s');
select pg_temp.keep('h1', public.record_courier_handover(pg_temp.courier(),
  '[{"order_id":"00000000-0000-4000-8000-0000000e7f01","method":"cash"},
    {"order_id":"00000000-0000-4000-8000-0000000e7f02","method":"card"}]', 50, null,
  '00000000-0000-4000-8000-0000000e7e03', pg_temp.seller()));
select results_eq($$select (pg_temp.k('h1') ->> 'expected_cash')::numeric, (pg_temp.k('h1') ->> 'card_amount')::numeric,
  (pg_temp.k('h1') ->> 'shortfall')::numeric, pg_temp.k('h1') ->> 'status'$$,
  $$values (60.00::numeric, 20.00::numeric, 10.00::numeric, 'waiting_owner'::text)$$,
  'AC 14-16: expected is the cash orders; the gap is debt; a seller''s hand-over waits');
select is(pg_temp.balance(), 10.00, 'AC 15: the shortfall is the courier''s debt');
select is(pg_temp.expected(), 145.00, 'AC 2: the handed cash enters the box at once');
select is(public.record_courier_handover(pg_temp.courier(),
  '[{"order_id":"00000000-0000-4000-8000-0000000e7f02","method":"card"},
    {"order_id":"00000000-0000-4000-8000-0000000e7f01","method":"cash"}]',
  50, null, '00000000-0000-4000-8000-0000000e7e03', pg_temp.seller()) ->> 'id', pg_temp.k('h1') ->> 'id',
  'AC 11: a resent hand-over returns the first one');
select throws_ok($$select public.record_courier_handover(pg_temp.courier(),
  '[{"order_id":"00000000-0000-4000-8000-0000000e7f01","method":"cash"}]', 50, null,
  '00000000-0000-4000-8000-0000000e7e03', pg_temp.seller())$$, 'ST141', null,
  'AC 11: a request key resent with other orders is refused');
select throws_ok($$select public.record_courier_handover(pg_temp.courier(),
  '[{"order_id":"00000000-0000-4000-8000-0000000e7f01","method":"cash"}]', 60, null, null, pg_temp.owner())$$,
  'ST141', null, 'AC 15: an order is in one active hand-over');
select throws_ok($$select public.record_courier_handover(pg_temp.courier(),
  '[{"order_id":"00000000-0000-4000-8000-0000000e7f03","method":"cash"}]', 30, null, null, pg_temp.owner())$$,
  'ST141', null, 'AC 13: an order delivered before the start is not settled here');
select throws_ok($$select public.record_courier_handover(pg_temp.courier(),
  '[{"order_id":"00000000-0000-4000-8000-0000000e7f04","method":"cash"}]', 20, null, null, pg_temp.owner())$$,
  'ST141', null, 'AC 13: an order not delivered is refused');
select is(jsonb_array_length(public.courier_orders_to_settle(pg_temp.courier(), pg_temp.owner())), 0,
  'AC 13: settled orders leave the list');
select throws_ok($$select public.confirm_courier_handover((pg_temp.k('h1') ->> 'id')::uuid, pg_temp.seller())$$,
  'RB001', null, 'AC 16: a seller cannot confirm');
select is(public.confirm_courier_handover((pg_temp.k('h1') ->> 'id')::uuid, pg_temp.owner()) ->> 'status', 'confirmed',
  'AC 16: the owner confirms');
select throws_ok($$select public.confirm_courier_handover((pg_temp.k('h1') ->> 'id')::uuid, pg_temp.owner())$$,
  'ST142', null, 'AC 16: a hand-over is confirmed once');
select throws_ok($$select public.reopen_courier_handover((pg_temp.k('h1') ->> 'id')::uuid, '', pg_temp.owner())$$,
  'ST142', null, 'AC 16: a reopen needs a reason');
select is(public.reopen_courier_handover((pg_temp.k('h1') ->> 'id')::uuid, 'wrong orders', pg_temp.owner()) ->> 'status',
  'reopened', 'AC 16: the owner reopens with a reason');
select results_eq($$select pg_temp.expected(), pg_temp.balance(),
  jsonb_array_length(public.courier_orders_to_settle(pg_temp.courier(), pg_temp.owner()))$$,
  $$values (95.00::numeric, 0.00::numeric, 2)$$,
  'AC 16: a reopen takes the cash out, undoes the debt and returns the orders');
select throws_ok($$select public.reopen_courier_handover((pg_temp.k('h1') ->> 'id')::uuid, 'again', pg_temp.owner())$$,
  'ST142', null, 'AC 16: a reopened hand-over is reopened once');
select throws_ok($$update public.courier_handovers set note = 'x' where id = (pg_temp.k('h1') ->> 'id')::uuid$$,
  'ST142', null, 'AC 16: a reopened hand-over is never edited');
select pg_temp.keep('h2', public.record_courier_handover(pg_temp.courier(),
  '[{"order_id":"00000000-0000-4000-8000-0000000e7f02","method":"cash"}]', 10, null, null, pg_temp.owner()));
select is(pg_temp.k('h2') ->> 'status', 'confirmed', 'AC 16: the owner''s hand-over is confirmed at once');
select is(pg_temp.balance(), 10.00, 'AC 15: a new shortfall');
select throws_ok($$select public.write_off_courier_debt(pg_temp.courier(), 4, 'lost', pg_temp.seller())$$,
  'RB001', null, 'AC 17: a seller cannot write courier debt off');
select throws_ok($$select public.write_off_courier_debt(pg_temp.courier(), 4, ' ', pg_temp.owner())$$,
  'ST143', null, 'AC 17: a write-off needs a reason');
select throws_ok($$select public.write_off_courier_debt(pg_temp.courier(), 11, 'lost', pg_temp.owner())$$,
  'ST143', null, 'AC 17: at most the debt');
select is((public.write_off_courier_debt(pg_temp.courier(), 4, 'lost', pg_temp.owner()) ->> 'balance')::numeric, 6.00,
  'AC 17: the owner writes part of it off');
select pg_temp.keep('h3', public.record_courier_handover(pg_temp.courier(),
  '[{"order_id":"00000000-0000-4000-8000-0000000e7f01","method":"cash"}]', 75, 'kept change', null, pg_temp.owner()));
select results_eq($$select (pg_temp.k('h3') ->> 'debt_paid')::numeric, (pg_temp.k('h3') ->> 'extra_amount')::numeric,
  (pg_temp.k('h3') ->> 'shortfall')::numeric, pg_temp.balance(), pg_temp.expected()$$,
  $$values (6.00::numeric, 9.00::numeric, 0.00::numeric, 0.00::numeric, 180.00::numeric)$$,
  'AC 15: extra cash pays the debt first; the rest is flagged extra');
select throws_ok($$select public.reopen_courier_handover((pg_temp.k('h2') ->> 'id')::uuid, 'wrong', pg_temp.owner())$$,
  'ST142', null, 'AC 16: a hand-over whose shortfall was paid later or written off is not reopened (debt below 0)');
select is((select counter_store_open_debt from public.counter_store_open_debt(public.default_store_id())), 25.00,
  'AC 17: courier debt is never in the customer debt total');

-- Grants and row security.
select is(has_function_privilege('authenticated', 'public.close_cash_box(uuid, numeric, uuid, text, uuid)', 'EXECUTE'),
  false, 'clients cannot close the box directly');
select is(has_function_privilege('store_api', 'public.record_courier_handover(uuid, jsonb, numeric, text, uuid, uuid)',
  'EXECUTE'), false, 'the store key cannot record a hand-over');
select is(has_function_privilege('service_role', 'public.record_cash_movement(text, numeric, text, uuid, uuid, uuid, uuid)',
  'EXECUTE'), true, 'the API records movements');
select is((select count(*)::int from pg_class where relrowsecurity and relname in ('cash_closes', 'cash_counts',
  'cash_movements', 'reservation_payments', 'courier_handovers', 'courier_handover_orders', 'courier_debt_writeoffs')),
  7, 'every new table has row security');

select * from finish();
rollback;
