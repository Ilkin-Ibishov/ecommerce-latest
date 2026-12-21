-- Slice S11 (docs/archive/tasks/s11-returns.md): customer returns of till sales and orders, their refunds by payment method,
-- the seller's return that waits for the owner, the transfer back of a prepaid order and gift boxes coming back.
-- Ids use the prefix 00000000-0000-4000-8000-0000000116..; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(101);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000116a01', 's11-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000116a02', 's11-seller@example.invalid'),
  ('00000000-0000-4000-8000-000000116a03', 's11-buyer@example.invalid'),
  ('00000000-0000-4000-8000-000000116a04', 's11-courier@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000116a01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-000000116a02';
update public.users set role = 'courier', store_role_id = null where id = '00000000-0000-4000-8000-000000116a04';
set local session_replication_role = origin;

-- v1 tracked (price 10, cost 5, 100 in stock), v2 a service (not tracked), v3 tracked (price 15, cost 8, 50).
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000116b00', 'pgtap-s11-returns', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-000000116b01', '00000000-0000-4000-8000-000000116b00', 'S11-V1', 10, true, true),
  ('00000000-0000-4000-8000-000000116b02', '00000000-0000-4000-8000-000000116b00', 'S11-V2', 10, false, false),
  ('00000000-0000-4000-8000-000000116b03', '00000000-0000-4000-8000-000000116b00', 'S11-V3', 15, false, true);
select public.set_opening_cost('00000000-0000-4000-8000-000000116b01', 5, false);
select public.set_opening_cost('00000000-0000-4000-8000-000000116b03', 8, false);
insert into public.stock_movements (variant_id, quantity_delta, reason) values
  ('00000000-0000-4000-8000-000000116b01', 100, 'manual_adjustment'),
  ('00000000-0000-4000-8000-000000116b03', 50, 'manual_adjustment');
insert into public.counter_customers (id, name, phone, debt_limit, created_by) values
  ('00000000-0000-4000-8000-000000116c01', 'Leyla', '+994501160001', 500, '00000000-0000-4000-8000-000000116a01');
select public.add_delivery_preset();

create function pg_temp.u(n text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000116a' || n)::uuid $$;
create function pg_temp.v(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000116b0' || n)::uuid $$;
create function pg_temp.s(n text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000116d' || n)::uuid $$;
create function pg_temp.o(n text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000116e' || n)::uuid $$;
create function pg_temp.on_hand(n int) returns numeric language sql as $$
  select on_hand from public.product_variants where id = pg_temp.v(n) $$;
create function pg_temp.balance() returns numeric language sql as $$
  select balance from public.counter_customer_debts(public.default_store_id(), '00000000-0000-4000-8000-000000116c01') $$;
-- A till sale of one line: q units of variant n charged at p, net after p_discount, by p_user; p_extra adds payments.
create function pg_temp.sell(p_id uuid, p_user uuid, p_n int, p_q int, p_p numeric, p_discount numeric, p_extra jsonb)
returns jsonb language sql as $$
  select public.post_counter_sale(jsonb_build_object(
    'id', p_id, 'sold_at', now(), 'payment_method', 'cash', 'note', null,
    'displayed_total', p_q * p_p - p_discount, 'bundle_discount', 0, 'owner_discount', p_discount,
    'total_amount', p_q * p_p - p_discount,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', pg_temp.v(p_n), 'quantity', p_q,
      'charged_unit_price', p_p, 'bundle_id', null, 'net_line_total', p_q * p_p - p_discount))) || p_extra,
    'h-' || p_id, p_user) $$;
-- A till return of line 1 of a sale.
create function pg_temp.ret(p_sale uuid, p_q int, p_reason text, p_user uuid, p_key text) returns jsonb language sql as $$
  select public.create_customer_return(jsonb_build_object('source', 'counter_sale', 'sale_id', p_sale,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'quantity', p_q, 'reason', p_reason))),
    p_key, 'h-' || p_key, p_user) $$;
create function pg_temp.refunds(p_id uuid) returns text language sql as $$
  select string_agg(method || ' ' || amount, ', ' order by method) from public.customer_return_refunds where return_id = p_id $$;
create function pg_temp.place(p_id uuid, p_q int, p_discount numeric) returns uuid language sql as $$
  select public.place_order_with_delivery(p_id, pg_temp.u('03'), 'Buyer S11', '+994500001160', 'Nizami 1',
    p_q * 10, p_discount, p_q * 10 - p_discount + 5,
    jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000000116b00',
      'variant_id', pg_temp.v(1), 'quantity', p_q, 'product_price_snapshot', 10, 'product_title_snapshot', 'S11',
      'line_total', p_q * 10)),
    'Bakı', (select id from public.delivery_methods where name = 'Bakı daxili' and store_id = public.default_store_id()),
    null, 5, null) $$;
create function pg_temp.deliver(p_id uuid) returns void language plpgsql as $$
begin
  perform public.set_order_status(p_id, 'phone_verified', pg_temp.u('01'));
  perform public.assign_order_courier(p_id, pg_temp.u('04'), pg_temp.u('01'));
  perform public.set_order_status(p_id, 'shipped', pg_temp.u('01'));
  perform public.set_order_status(p_id, 'delivered', pg_temp.u('01'));
end $$;
create function pg_temp.oret(p_order uuid, p_q int, p_reason text, p_method text, p_key text) returns jsonb language sql as $$
  select public.create_customer_return(jsonb_build_object('source', 'order', 'order_id', p_order, 'method', p_method,
    'lines', jsonb_build_array(jsonb_build_object(
      'order_item_id', (select id from public.order_items where order_id = p_order limit 1),
      'quantity', p_q, 'reason', p_reason))),
    p_key, 'h-' || p_key, pg_temp.u('01')) $$;
create temp table k (name text primary key, id uuid);

-- AC 0: the tables.
select has_table('public', 'customer_returns', 'returns are kept');
select has_table('public', 'customer_return_lines', 'with their lines');
select has_table('public', 'customer_return_refunds', 'and their refunds by method');

-- AC 1: the owner takes back units of a till sale: stock comes back at the sale's cost, money in cash, rounding
-- adds up to the line.
select is((pg_temp.sell(pg_temp.s('01'), pg_temp.u('01'), 1, 3, 10, 1, '{}'))->>'status', 'posted', 'a sale of 3 for 29 posts');
insert into k values ('r1', (pg_temp.ret(pg_temp.s('01'), 1, 'change_of_mind', pg_temp.u('01'), 's11-k1')->>'id')::uuid);
select is((select status || ' ' || refund_total from public.customer_returns where id = (select id from k where name = 'r1')),
  'posted 9.67', 'AC 1: one unit back refunds 29 x 1/3 = 9.67 and posts');
select is(pg_temp.refunds((select id from k where name = 'r1')), 'cash 9.67', 'AC 5: a cash sale refunds in cash');
select is(pg_temp.on_hand(1), 98.000, 'AC 1: the unit is back on the shelf (100 - 3 + 1)');
select is((select smc.unit_cost from public.stock_movements sm join public.stock_movement_costs smc on smc.movement_id = sm.id
  where sm.transaction_id = pg_temp.s('01') and sm.reason = 'customer_return'), 5.0000,
  'AC 1: it comes back at the cost it went out at');
select is((select reference_type || ' ' || (correlation_id is not null) from public.stock_movements
  where transaction_id = pg_temp.s('01') and reason = 'customer_return'), 'counter_sale true',
  'AC 1: the movement points at the sale and its out movement');
insert into k values ('r2', (pg_temp.ret(pg_temp.s('01'), 2, 'change_of_mind', pg_temp.u('01'), 's11-k2')->>'id')::uuid);
select is((select refund_total from public.customer_returns where id = (select id from k where name = 'r2')), 19.33,
  'AC 1: the rest refunds 29 - 9.67 = 19.33, so the line comes back whole');
select throws_ok($$select pg_temp.ret(pg_temp.s('01'), 1, 'change_of_mind', pg_temp.u('01'), 's11-k3')$$, 'ST166', null,
  'AC 4: no more units than were sold come back');
select is((select count(*)::int from public.customer_returns where request_key = 's11-k3'), 0, 'and nothing is kept');
select isnt((select return_number from public.customer_returns where id = (select id from k where name = 'r1')),
  (select return_number from public.customer_returns where id = (select id from k where name = 'r2')), 'each return has its own number');

-- AC 15: the screen's view of a sale: lines with what came back, and the returns so far.
select is((public.customer_return_source('counter_sale', (select sale_number from public.counter_sales where id = pg_temp.s('01')), null)
  ->'lines'->0->>'returned')::int, 3, 'AC 15: the sale shows all 3 units back');
select is(jsonb_array_length(public.customer_return_source('counter_sale',
  (select sale_number from public.counter_sales where id = pg_temp.s('01')), null)->'returns'), 2, 'AC 15: with its two returns');
select throws_ok($$select public.customer_return_source('counter_sale', 999999, null)$$, 'ST016', null,
  'AC 15: an unknown receipt number is not found');

-- AC 6: a sale with a return is never voided, even on its day.
select throws_ok($$select public.void_counter_sale(pg_temp.s('01'), 'mistake', pg_temp.u('01'))$$, 'ST169', null,
  'AC 6: a sale with a return cannot be voided');

-- AC 12: the same key answers the first return; another body with that key is refused.
select is((pg_temp.ret(pg_temp.s('01'), 1, 'change_of_mind', pg_temp.u('01'), 's11-k1'))->>'replayed', 'true',
  'AC 12: the same key and body replays');
select is((pg_temp.ret(pg_temp.s('01'), 1, 'change_of_mind', pg_temp.u('01'), 's11-k1'))->>'id',
  (select id::text from k where name = 'r1'), 'AC 12: with the first return');
select throws_ok($$select public.create_customer_return(jsonb_build_object('source', 'counter_sale', 'sale_id', pg_temp.s('01'),
    'lines', '[{"line_no":1,"quantity":1,"reason":"faulty"}]'::jsonb), 's11-k1', 'other-hash', pg_temp.u('01'))$$,
  'ST020', null, 'AC 12: another body with the same key is refused');

-- AC 2: faulty and damaged units come in and are written off at once; the refund goes back by card first.
select is((pg_temp.sell(pg_temp.s('02'), pg_temp.u('01'), 1, 2, 10, 0,
  '{"payments":[{"method":"card","amount":10},{"method":"cash","amount":10}]}'))->>'status', 'posted', 'a split sale of 2 posts');
select is(pg_temp.on_hand(1), 98.000, 'stock is 98 after selling 2 more and before the returns');
insert into k values ('r3', (pg_temp.ret(pg_temp.s('02'), 1, 'faulty', pg_temp.u('01'), 's11-k4')->>'id')::uuid);
select is(pg_temp.on_hand(1), 98.000, 'AC 2: a faulty unit never reaches the shelf');
select is((select note from public.stock_movements where reason = 'damage_write_off' and transaction_id = (select id from k where name = 'r3')),
  'faulty: return ' || (select return_number from public.customer_returns where id = (select id from k where name = 'r3')),
  'AC 2: it is written off as faulty with the return number');
select is((select reference_type from public.stock_movements where reason = 'damage_write_off' and transaction_id = (select id from k where name = 'r3')),
  'customer_return', 'AC 2: the write-off names the return');
select is(pg_temp.refunds((select id from k where name = 'r3')), 'card 10.00', 'AC 5: the card leg is refunded first');
insert into k values ('r4', (pg_temp.ret(pg_temp.s('02'), 1, 'damaged', pg_temp.u('01'), 's11-k5')->>'id')::uuid);
select is(pg_temp.refunds((select id from k where name = 'r4')), 'cash 10.00', 'AC 5: with the card leg used, the rest is cash');
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';
select is((select units::int from public.get_loss_report((now() at time zone 'Asia/Baku')::date, (now() at time zone 'Asia/Baku')::date)
  where kind = 'write_off' and reason = 'faulty'), 1, 'AC 2: the loss report counts the faulty unit');
select is((select units::int from public.get_loss_report((now() at time zone 'Asia/Baku')::date, (now() at time zone 'Asia/Baku')::date)
  where kind = 'write_off' and reason = 'damaged'), 1, 'AC 2: and the damaged one');
reset request.jwt.claims;

-- AC 5: a debt sale lowers the debt still owed first; what was already repaid comes back in cash.
select is((pg_temp.sell(pg_temp.s('03'), pg_temp.u('01'), 1, 4, 10, 0,
  '{"customer_id":"00000000-0000-4000-8000-000000116c01","payments":[{"method":"debt","amount":40}]}'))->>'status',
  'posted', 'a debt sale of 40 posts');
select lives_ok($$select public.record_counter_debt_entry('00000000-0000-4000-8000-000000116c01', 'repayment', 15, 'cash', null, pg_temp.u('01'))$$,
  'the customer repays 15');
select is(pg_temp.balance(), 25.00, 'the customer owes 25');
insert into k values ('r5', (pg_temp.ret(pg_temp.s('03'), 3, 'change_of_mind', pg_temp.u('01'), 's11-k6')->>'id')::uuid);
select is(pg_temp.refunds((select id from k where name = 'r5')), 'cash 5.00, debt 25.00',
  'AC 5: 30 back lowers the debt by the 25 owed and gives 5 in cash');
select is(pg_temp.balance(), 0.00, 'AC 5: the customer owes nothing');
select is((select kind || ' ' || amount from public.counter_debt_entries where return_id = (select id from k where name = 'r5')),
  'return 25.00', 'AC 5: a return debt entry records it');
select throws_ok($$select public.reverse_counter_debt_entry((select id from public.counter_debt_entries
    where return_id = (select id from k where name = 'r5')), 'oops', pg_temp.u('01'))$$, 'ST092', null,
  'AC 5: a return debt entry is never reversed by hand');
insert into k values ('r6', (pg_temp.ret(pg_temp.s('03'), 1, 'change_of_mind', pg_temp.u('01'), 's11-k7')->>'id')::uuid);
select is(pg_temp.refunds((select id from k where name = 'r6')), 'cash 10.00', 'AC 5: with no debt left the last unit is cash');

-- AC 3: change of mind and damaged within 14 days; faulty any time.
select lives_ok($$select pg_temp.sell(pg_temp.s('04'), pg_temp.u('01'), 1, 3, 10, 0, '{}')$$, 'an old sale');
set local session_replication_role = replica;
update public.counter_sales set posting_date = now() - interval '15 days' where id = pg_temp.s('04');
set local session_replication_role = origin;
select throws_ok($$select pg_temp.ret(pg_temp.s('04'), 1, 'change_of_mind', pg_temp.u('01'), 's11-k8')$$, 'ST165', null,
  'AC 3: change of mind after 14 days is refused');
select throws_ok($$select pg_temp.ret(pg_temp.s('04'), 1, 'damaged', pg_temp.u('01'), 's11-k8')$$, 'ST165', null,
  'AC 3: damaged after 14 days is refused');
select is((pg_temp.ret(pg_temp.s('04'), 1, 'faulty', pg_temp.u('01'), 's11-k8'))->>'status', 'posted',
  'AC 3: faulty is taken after 14 days');
set local session_replication_role = replica;
update public.counter_sales set posting_date = now() - interval '14 days' where id = pg_temp.s('04');
set local session_replication_role = origin;
select is((pg_temp.ret(pg_temp.s('04'), 1, 'change_of_mind', pg_temp.u('01'), 's11-k9'))->>'status', 'posted',
  'AC 3: on the 14th day change of mind is still taken');

-- AC 6: a service line is refunded with no movement.
select lives_ok($$select pg_temp.sell(pg_temp.s('05'), pg_temp.u('01'), 2, 1, 10, 0, '{}')$$, 'a service sale');
insert into k values ('r7', (pg_temp.ret(pg_temp.s('05'), 1, 'change_of_mind', pg_temp.u('01'), 's11-k10')->>'id')::uuid);
select is(pg_temp.refunds((select id from k where name = 'r7')), 'cash 10.00', 'AC 6: a service is refunded');
select is((select count(*)::int from public.stock_movements where transaction_id = pg_temp.s('05') and reason = 'customer_return'),
  0, 'AC 6: with no movement');

-- AC 9-10: a seller's return waits for the owner; the owner approves or rejects it once.
select lives_ok($$select pg_temp.sell(pg_temp.s('06'), pg_temp.u('02'), 1, 2, 10, 0, '{}')$$, 'a seller sells 2');
insert into k values ('w1', (pg_temp.ret(pg_temp.s('06'), 1, 'change_of_mind', pg_temp.u('02'), 's11-k11')->>'id')::uuid);
select is((select status from public.customer_returns where id = (select id from k where name = 'w1')), 'needs_owner',
  'AC 9: a seller''s return waits');
select is((select count(*)::int from public.stock_movements where transaction_id = pg_temp.s('06') and reason = 'customer_return'),
  0, 'AC 9: nothing moves while it waits');
select is(pg_temp.refunds((select id from k where name = 'w1')), null, 'AC 9: and no money');
select throws_ok($$select pg_temp.ret(pg_temp.s('06'), 2, 'change_of_mind', pg_temp.u('02'), 's11-k12')$$, 'ST166', null,
  'AC 4: a waiting return counts against what can still come back');
select throws_ok($$select public.approve_customer_return((select id from k where name = 'w1'), pg_temp.u('02'))$$, 'RB001', null,
  'AC 9: a seller cannot approve');
select throws_ok($$select public.reject_customer_return((select id from k where name = 'w1'), ' ', pg_temp.u('01'))$$, 'ST160', null,
  'AC 10: a rejection needs a reason');
select is((public.reject_customer_return((select id from k where name = 'w1'), 'no receipt', pg_temp.u('01')))->>'status',
  'rejected', 'AC 10: the owner rejects with a reason');
select throws_ok($$select public.reject_customer_return((select id from k where name = 'w1'), 'again', pg_temp.u('01'))$$, 'ST163', null,
  'AC 10: a decided return is not decided again');
insert into k values ('w2', (pg_temp.ret(pg_temp.s('06'), 2, 'change_of_mind', pg_temp.u('02'), 's11-k13')->>'id')::uuid);
create temp table cashbox (n numeric);
insert into cashbox select (public.cash_box_totals('00000000-0000-4000-8000-000000000001')->>'return_refund_cash')::numeric;
select is((public.cash_box_totals('00000000-0000-4000-8000-000000000001')->>'return_refund_cash')::numeric, (select n from cashbox),
  'AC 9: a waiting return takes no cash out of the box');
select is((select status from public.customer_returns where id = (select id from k where name = 'w2')), 'needs_owner',
  'AC 10: a rejected return frees its units');
select is((public.approve_customer_return((select id from k where name = 'w2'), pg_temp.u('01')))->>'status', 'posted',
  'AC 9: the owner approves');
select is(pg_temp.refunds((select id from k where name = 'w2')), 'cash 20.00', 'AC 9: the money goes back at approval');
select is((public.cash_box_totals('00000000-0000-4000-8000-000000000001')->>'return_refund_cash')::numeric,
  (select n from cashbox) - 20, 'AC 5: the cash handed back leaves the cash box');
select is((select count(*)::int from public.stock_movements where transaction_id = pg_temp.s('06') and reason = 'customer_return'),
  1, 'AC 9: and the stock');
select is((select resolved_by from public.customer_returns where id = (select id from k where name = 'w2')), pg_temp.u('01'),
  'AC 9: the approval names the owner');
select throws_ok($$select public.approve_customer_return((select id from k where name = 'w2'), pg_temp.u('01'))$$, 'ST163', null,
  'AC 9: an approved return is not approved again');

-- AC 11: a return is never edited or deleted.
select throws_ok($$update public.customer_returns set note = 'x' where id = (select id from k where name = 'r1')$$, 'ST161', null,
  'AC 11: a return is never edited');
select throws_ok($$delete from public.customer_returns where id = (select id from k where name = 'r1')$$, 'ST161', null,
  'AC 11: or deleted');
select throws_ok($$update public.customer_return_lines set quantity = 2 where return_id = (select id from k where name = 'r1')$$, 'ST161', null,
  'AC 11: its lines never change');
select throws_ok($$delete from public.customer_return_refunds where return_id = (select id from k where name = 'r1')$$, 'ST161', null,
  'AC 11: nor its refunds');

-- AC 13: who may record a return; what cannot come back.
select throws_ok($$select pg_temp.ret(pg_temp.s('01'), 1, 'change_of_mind', pg_temp.u('04'), 's11-k14')$$, 'RB001', null,
  'AC 13: a courier records no return');
select throws_ok($$select pg_temp.ret(pg_temp.s('01'), 1, 'lost', pg_temp.u('01'), 's11-k14')$$, 'ST160', null,
  'AC 13: an unknown reason is refused');
select throws_ok($$select pg_temp.ret(pg_temp.s('01'), 0, 'change_of_mind', pg_temp.u('01'), 's11-k14')$$, 'ST160', null,
  'AC 13: 0 units are refused');
select throws_ok($$select public.create_customer_return(jsonb_build_object('source', 'counter_sale', 'sale_id', pg_temp.s('01'),
    'lines', '[{"line_no":7,"quantity":1,"reason":"faulty"}]'::jsonb), 's11-k14', 'h', pg_temp.u('01'))$$, 'ST160', null,
  'AC 13: a line the sale does not have is refused');
select throws_ok($$select pg_temp.ret('00000000-0000-4000-8000-000000116dff', 1, 'faulty', pg_temp.u('01'), 's11-k14')$$, 'ST016', null,
  'AC 13: an unknown sale is not found');
select lives_ok($$select pg_temp.sell(pg_temp.s('07'), pg_temp.u('01'), 1, 1, 10, 0, '{}')$$, 'a sale to void');
select lives_ok($$select public.void_counter_sale(pg_temp.s('07'), 'mistake', pg_temp.u('01'))$$, 'it is voided');
select throws_ok($$select pg_temp.ret(pg_temp.s('07'), 1, 'faulty', pg_temp.u('01'), 's11-k14')$$, 'ST164', null,
  'AC 6: a voided sale takes no return');

-- AC 7-8: a delivered order comes back at what was paid, coupon spread over its lines, fee with the whole order.
select lives_ok($$select pg_temp.place(pg_temp.o('01'), 3, 3)$$, 'an order of 3 for 30 less a 3 coupon and a 5 fee');
select throws_ok($$select pg_temp.oret(pg_temp.o('01'), 1, 'change_of_mind', 'cash', 's11-k15')$$, 'ST164', null,
  'AC 7: an order not yet delivered takes no goods back');
select lives_ok($$select pg_temp.deliver(pg_temp.o('01'))$$, 'the order is delivered');
select throws_ok($$select pg_temp.oret(pg_temp.o('01'), 1, 'change_of_mind', 'card', 's11-k15')$$, 'ST160', null,
  'AC 7: an order refund is cash or card to card');
insert into k values ('o1', (pg_temp.oret(pg_temp.o('01'), 1, 'change_of_mind', 'card_to_card', 's11-k15')->>'id')::uuid);
select is((select refund_total || ' ' || fee_refund from public.customer_returns where id = (select id from k where name = 'o1')),
  '9.00 0.00', 'AC 7: one unit refunds its paid share 27 / 3 = 9, no fee');
select is(pg_temp.refunds((select id from k where name = 'o1')), 'card_to_card 9.00', 'AC 7: by card to card');
select is((select smc.unit_cost from public.stock_movements sm join public.stock_movement_costs smc on smc.movement_id = sm.id
  where sm.reference_id = pg_temp.o('01')::text and sm.reason = 'customer_return'), 5.0000, 'AC 7: back at the order''s cost');
insert into k values ('o2', (pg_temp.oret(pg_temp.o('01'), 2, 'change_of_mind', 'cash', 's11-k16')->>'id')::uuid);
select is((select refund_total || ' ' || fee_refund from public.customer_returns where id = (select id from k where name = 'o2')),
  '23.00 5.00', 'AC 8: the rest refunds 18 and the fee of 5 with the whole order back');
select is((public.customer_return_source('order', null, pg_temp.o('01'))->'lines'->0->>'paid_total')::numeric, 27.00,
  'AC 15: the order line shows what was paid after the coupon');
select throws_ok($$select pg_temp.oret(pg_temp.o('01'), 1, 'change_of_mind', 'cash', 's11-k17')$$, 'ST166', null,
  'AC 4: nothing more comes back from the order');

-- AC 8b: a cancelled prepaid order gets its transfer back, never more than was paid.
select lives_ok($$select pg_temp.place(pg_temp.o('02'), 2, 0)$$, 'an order of 25');
select lives_ok($$select public.record_order_transfer(pg_temp.o('02'), pg_temp.u('01'), 25, null)$$, 'paid 25 by transfer');
select lives_ok($$select public.set_order_status(pg_temp.o('02'), 'cancelled', pg_temp.u('01'))$$, 'then cancelled');
select is((public.customer_return_source('order', null, pg_temp.o('02'))->>'transfer_refundable')::numeric, 25.00,
  'AC 15: the cancelled order shows 25 to transfer back');
select throws_ok($$select public.create_customer_return(jsonb_build_object('source', 'order', 'order_id', pg_temp.o('02'),
    'transfer_amount', 26, 'lines', '[]'::jsonb), 's11-k18', 'h18', pg_temp.u('01'))$$, 'ST168', null,
  'AC 8b: more than was paid is refused');
select is((public.create_customer_return(jsonb_build_object('source', 'order', 'order_id', pg_temp.o('02'),
    'transfer_amount', 25, 'lines', '[]'::jsonb), 's11-k19', 'h19', pg_temp.u('01')))->>'refund_total', '25.00',
  'AC 8b: the 25 goes back');
select throws_ok($$select public.create_customer_return(jsonb_build_object('source', 'order', 'order_id', pg_temp.o('02'),
    'transfer_amount', 1, 'lines', '[]'::jsonb), 's11-k20', 'h20', pg_temp.u('01'))$$, 'ST168', null,
  'AC 8b: and nothing more');

-- AC 14: a gift box comes back to box stock only with the parts it was sold with; a faulty box is written off.
insert into k values ('box', public.save_gift_box(null, pg_temp.u('01'), jsonb_build_object('name', 'S11 qutu', 'price', 25,
  'parts', jsonb_build_array(jsonb_build_object('variant_id', pg_temp.v(1), 'quantity', 1),
                             jsonb_build_object('variant_id', pg_temp.v(3), 'quantity', 1)))));
insert into k select 'boxv', pv.id from public.product_variants pv where pv.product_id = (select id from k where name = 'box');
insert into k values ('b1', (public.plan_assembly_batch((select id from k where name = 'box'), 3, null, null, null, pg_temp.u('01'))->>'id')::uuid);
select lives_ok($$select public.confirm_assembly((select id from k where name = 'b1'), 3, 'k1', pg_temp.u('01'))$$, 'three boxes are made');
select lives_ok($$select public.post_counter_sale(jsonb_build_object('id', pg_temp.s('08'), 'sold_at', now(),
    'payment_method', 'cash', 'note', null, 'displayed_total', 75, 'bundle_discount', 0, 'owner_discount', 0, 'total_amount', 75,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', (select id from k where name = 'boxv'), 'quantity', 3,
      'charged_unit_price', 25, 'bundle_id', null, 'net_line_total', 75))), 'h-box', pg_temp.u('01'))$$, 'all three boxes are sold');
select is((pg_temp.ret(pg_temp.s('08'), 1, 'change_of_mind', pg_temp.u('01'), 's11-k21'))->>'status', 'posted',
  'AC 14: a whole box comes back');
select is((select on_hand from public.product_variants where id = (select id from k where name = 'boxv')), 1.000,
  'AC 14: to box stock');
select lives_ok($$select public.post_counter_sale(jsonb_build_object('id', pg_temp.s('0a'), 'sold_at', now(),
    'payment_method', 'cash', 'note', null, 'displayed_total', 25, 'bundle_discount', 0, 'owner_discount', 0, 'total_amount', 25,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', (select id from k where name = 'boxv'), 'quantity', 1,
      'charged_unit_price', 25, 'bundle_id', null, 'net_line_total', 25))), 'h-box2', pg_temp.u('01'))$$, 'the returned box is sold again');
select is((select status from public.assembly_batches where id = (select id from k where name = 'b1')), 'closed', 'the batch closed with its last box');
select lives_ok($$select public.save_gift_box((select id from k where name = 'box'), pg_temp.u('01'), jsonb_build_object('name', 'S11 qutu',
    'price', 25, 'parts', jsonb_build_array(jsonb_build_object('variant_id', pg_temp.v(1), 'quantity', 1),
                                          jsonb_build_object('variant_id', pg_temp.v(3), 'quantity', 2))))$$,
  'the box gets a new parts list once it has no stock');
select throws_ok($$select pg_temp.ret(pg_temp.s('08'), 1, 'change_of_mind', pg_temp.u('01'), 's11-k22')$$, 'ST167', null,
  'AC 14: a box sold with the old parts does not go back to box stock');
select is((pg_temp.ret(pg_temp.s('08'), 1, 'faulty', pg_temp.u('01'), 's11-k23'))->>'status', 'posted',
  'AC 14: a faulty box is taken back');
select is((select on_hand from public.product_variants where id = (select id from k where name = 'boxv')), 0.000,
  'AC 14: and written off, never on the shelf');

select * from finish();
rollback;
