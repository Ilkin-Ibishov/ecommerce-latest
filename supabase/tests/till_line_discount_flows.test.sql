-- What happens to a till sale that has a line discount: approval, void, withdrawal, resend, payments, debt, returns and
-- the margin report. The amount, the limit and the refusals are in till_line_discount.test.sql.
-- Ids use the prefix 00000000-0000-4000-8000-0000000970..; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000097a001', 'line-discount-flow-owner@example.invalid'),
  ('00000000-0000-4000-8000-00000097a002', 'line-discount-flow-seller@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-00000097a001';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id)
  where id = '00000000-0000-4000-8000-00000097a002';
set local session_replication_role = origin;

-- v1 vase (list 100, cost 60), v2 candle (list 10, cost 8), v3 soap (list 3.33, cost 1), 100 of each.
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-00000097b000', 'pgtap-line-discount-flow', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-00000097b001', '00000000-0000-4000-8000-00000097b000', 'LDF-VASE', 100, true, true),
  ('00000000-0000-4000-8000-00000097b002', '00000000-0000-4000-8000-00000097b000', 'LDF-CANDLE', 10, false, true),
  ('00000000-0000-4000-8000-00000097b003', '00000000-0000-4000-8000-00000097b000', 'LDF-SOAP', 3.33, false, true);
create function pg_temp.v(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-00000097b00' || n)::uuid $$;
create function pg_temp.u(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-00000097a00' || n)::uuid $$;
create function pg_temp.s(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-00000097d00' || n)::uuid $$;
select public.set_opening_cost(pg_temp.v(1), 60, false), public.set_opening_cost(pg_temp.v(2), 8, false),
       public.set_opening_cost(pg_temp.v(3), 1, false);
insert into public.stock_movements (variant_id, quantity_delta, reason)
select pg_temp.v(n), 100, 'manual_adjustment' from generate_series(1, 3) n;
insert into public.counter_customers (id, name, phone, debt_limit, created_by)
values ('00000000-0000-4000-8000-00000097c001', 'Leyla', '+994500970001', 500, pg_temp.u(1));

-- p_lines as in till_line_discount.test.sql; p_extra adds payments, a customer or a hash ("h").
create function pg_temp.sell(p_n int, p_user int, p_lines jsonb, p_extra jsonb default '{}') returns jsonb language sql as $$
  select public.post_counter_sale(jsonb_build_object(
    'id', pg_temp.s(p_n), 'sold_at', '2026-12-22T10:00:00Z', 'payment_method', 'cash', 'note', null, 'bundle_discount', 0,
    'owner_discount', 0, 'displayed_total', (select sum((l->>'n')::numeric) from jsonb_array_elements(p_lines) l),
    'total_amount', (select sum((l->>'n')::numeric) from jsonb_array_elements(p_lines) l),
    'lines', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('line_no', o, 'variant_id', pg_temp.v((l->>'v')::int),
        'quantity', l->'q', 'charged_unit_price', l->'p', 'net_line_total', l->'n', 'discount_type', l->'t',
        'discount_value', l->'d')) order by o)
      from jsonb_array_elements(p_lines) with ordinality as e(l, o))) || (p_extra - 'h'),
    coalesce(p_extra->>'h', 'h-' || p_n), pg_temp.u(p_user)) $$;
create function pg_temp.on_hand(n int) returns numeric language sql as $$
  select on_hand from public.product_variants where id = pg_temp.v(n) $$;
create function pg_temp.status(n int) returns text language sql as $$ select status from public.counter_sales where id = pg_temp.s(n) $$;
create function pg_temp.line(p_n int, p_line int) returns text language sql as $$
  select concat_ws('|', discount_type, discount_value, line_discount, net_line_total)
  from public.counter_sale_lines where sale_id = pg_temp.s(p_n) and line_no = p_line $$;
-- The money a return of p_q units of a line gives back.
create function pg_temp.ret(p_n int, p_line int, p_q int, p_key text) returns numeric language sql as $$
  with r as (select public.create_customer_return(jsonb_build_object('source', 'counter_sale', 'sale_id', pg_temp.s(p_n),
    'lines', jsonb_build_array(jsonb_build_object('line_no', p_line, 'quantity', p_q, 'reason', 'change_of_mind'))),
    p_key, 'h-' || p_key, pg_temp.u(1)) as j)
  select (r.j->>'refund_total')::numeric from r $$;

-- A held sale keeps its discount and moves nothing until it is approved.
select is(pg_temp.sell(1, 2, '[{"v":2,"q":3,"p":10,"t":"percent","d":25,"n":22.5}]')->>'status', 'needs_owner', 'a held sale');
select is(pg_temp.on_hand(2), 100::numeric, 'moves no stock');
select lives_ok($$select public.post_pending_counter_sale(pg_temp.s(1), pg_temp.u(1))$$, 'the owner approves it');
select is(pg_temp.status(1), 'posted', 'it is posted');
select is(pg_temp.line(1, 1), 'percent|25.00|7.50|22.50', 'with its discount');
select is(pg_temp.on_hand(2), 97::numeric, 'and the stock leaves then');
select lives_ok($$select public.void_counter_sale(pg_temp.s(1), 'mistake', pg_temp.u(1))$$, 'it can be voided');
select is(pg_temp.on_hand(2), 100::numeric, 'and the stock is back');
select is(pg_temp.sell(2, 2, '[{"v":2,"q":3,"p":10,"t":"amount","d":10,"n":20}]')->>'status', 'needs_owner', 'another held sale');
select lives_ok($$select public.withdraw_counter_sale(pg_temp.s(2), pg_temp.u(2))$$, 'AC-15: the seller withdraws it');
select is(pg_temp.status(2), 'voided', 'AC-15: it is voided');

-- A resend and a direct change.
select is(pg_temp.sell(3, 1, '[{"v":1,"q":1,"p":100,"n":100},{"v":2,"q":3,"p":10,"t":"percent","d":10,"n":27}]')->>'replayed',
  'false', 'a sale of 127.00');
select is(pg_temp.sell(3, 1, '[{"v":1,"q":1,"p":100,"n":100},{"v":2,"q":3,"p":10,"t":"percent","d":10,"n":27}]')->>'replayed',
  'true', 'the same sale sent again is recorded once');
select throws_ok($$select pg_temp.sell(3, 1, '[{"v":2,"q":3,"p":10,"n":30}]', '{"h":"other"}')$$, 'ST020', null,
  'the same id with another cart is refused');
select throws_ok($$update public.counter_sale_lines set line_discount = 1 where sale_id = pg_temp.s(3) and line_no = 2$$, '55000',
  null, 'a stored discount cannot be changed');

-- Returns give back what was paid for that line.
select is(pg_temp.ret(3, 1, 1, 'ldf-1'), 100.00, 'AC-13: the vase gives 100.00 back; the candle''s discount does not touch it');
select is(pg_temp.sell(4, 1, '[{"v":2,"q":3,"p":10,"t":"amount","d":10,"n":20}]')->>'status', 'posted', '3 candles for 20.00');
select is(pg_temp.ret(4, 1, 1, 'ldf-2'), 6.67, 'the first gives 6.67 back');
select is(pg_temp.ret(4, 1, 1, 'ldf-3'), 6.66, 'the second 6.66');
select is(pg_temp.ret(4, 1, 1, 'ldf-4'), 6.67, 'the third 6.67: 20.00 in all');

-- Payments: the parts and the debt use the total after the discount (AC-14).
select throws_ok($$select pg_temp.sell(5, 1, '[{"v":2,"q":3,"p":10,"t":"percent","d":10,"n":27}]',
  '{"payments":[{"method":"cash","amount":20},{"method":"card","amount":10}]}')$$, 'ST084', null, 'AC-14: parts of 30.00 are refused');
select is(pg_temp.sell(5, 1, '[{"v":2,"q":3,"p":10,"t":"percent","d":10,"n":27}]',
  '{"payments":[{"method":"cash","amount":17},{"method":"card","amount":10}]}')->>'status', 'posted', 'AC-14: parts of 27.00 post');
select is(pg_temp.sell(6, 1, '[{"v":2,"q":3,"p":10,"t":"percent","d":10,"n":27}]',
  '{"payments":[{"method":"debt","amount":27}],"customer_id":"00000000-0000-4000-8000-00000097c001"}')->>'status', 'posted', 'on debt');
select is((select balance from public.counter_customer_debts(public.default_store_id(), '00000000-0000-4000-8000-00000097c001')),
  27.00, 'the customer owes 27.00');

-- A till without the new fields, and a reservation picked up: no line discount.
select is(pg_temp.sell(7, 2, '[{"v":2,"q":3,"p":10,"n":30}]')->>'status', 'posted', 'AC-16: a payload without the fields');
select is(pg_temp.line(7, 1), '0.00|30.00', 'AC-16: stores no discount');
insert into public.reservations (id, reservation_number, variant_id, quantity, customer_name, customer_phone, hold_type, status,
  agreed_price, paid_amount, created_by)
values (pg_temp.s(8), 'RES-LDF-8', pg_temp.v(2), 1, 'Customer', '+994500000000', 'deposit', 'active', 10, 4, pg_temp.u(2));
select public.fulfil_reservation(pg_temp.s(8), pg_temp.u(2), 6, 'cash');
select is((select concat_ws('|', l.discount_type, l.line_discount, l.net_line_total) from public.counter_sale_lines l
           join public.counter_sales cs on cs.id = l.sale_id where cs.payload_hash = 'reservation:' || pg_temp.s(8)),
  '0.00|10.00', 'a pick-up writes its line without one');

-- The margin report counts the revenue after the discount. It runs as store_api and sees the store the claims name.
select is(pg_temp.sell(9, 1, '[{"v":3,"q":3,"p":3.33,"t":"percent","d":12.5,"n":8.74}]')->>'status', 'posted', '3 soaps less 12.5%');
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';
select is((select r.revenue from public.get_margin_report(now() - interval '1 day', now() + interval '1 day') r
           where r.variant_id = pg_temp.v(3)), 8.74, 'count as revenue of 8.74');

select * from finish();
rollback;
