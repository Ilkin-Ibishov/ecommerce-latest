-- Slice S4 WP2 (docs/archive/tasks/s4-stock-flows.md AC 11-13): the till correction "there are N" and reserved units
-- at the till. The void day and the hold pick-up (AC 15-16) are in s4_till_pickup.test.sql.
-- Fixed id prefix 00000000-0000-4000-8000-0000000d2...; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(44);

-- People: an owner and a seller in the default store.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000d2a01', 's4-till-owner@example.invalid'),
  ('00000000-0000-4000-8000-0000000d2a02', 's4-till-seller@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000d2a01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000d2a02';
set local session_replication_role = origin;

-- One product with stock-tracked variants v1..v9 (price 10, cost 5) and a service variant v0.
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000d2b00', 'pgtap-s4-till', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-0000000d2b0' || n)::uuid, '00000000-0000-4000-8000-0000000d2b00',
       'S4T-V' || n, 10, n = 1, n <> 0
from generate_series(0, 9) n;
select public.set_opening_cost(('00000000-0000-4000-8000-0000000d2b0' || n)::uuid, 5, false) from generate_series(0, 9) n;

create function pg_temp.v(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000d2b0' || n)::uuid $$;
create function pg_temp.stock(n int, q numeric) returns void language sql as $$
  select public.set_variant_stock_safe(pg_temp.v(n), q, '00000000-0000-4000-8000-0000000d2a01') $$;
create function pg_temp.on_hand(n int) returns numeric language sql as $$
  select on_hand from public.product_variants where id = pg_temp.v(n) $$;
create function pg_temp.moves() returns bigint language sql as $$
  select count(*) from public.stock_movements where variant_id::text like '00000000-0000-4000-8000-0000000d2b0%' $$;

-- A till sale at 10 a unit. p_lines: [{"v": n, "q": qty, "n": counted (optional)}].
create function pg_temp.sell(p_id uuid, p_lines jsonb, p_user uuid default '00000000-0000-4000-8000-0000000d2a02')
returns jsonb language sql as $$
  select public.post_counter_sale(jsonb_build_object(
    'id', p_id, 'sold_at', now(), 'payment_method', 'cash', 'note', null,
    'displayed_total', (select sum((l->>'q')::int * 10) from jsonb_array_elements(p_lines) l),
    'bundle_discount', 0, 'owner_discount', 0,
    'total_amount', (select sum((l->>'q')::int * 10) from jsonb_array_elements(p_lines) l),
    'lines', (select jsonb_agg(jsonb_build_object('line_no', o, 'variant_id', pg_temp.v((l->>'v')::int),
                'quantity', (l->>'q')::int, 'charged_unit_price', 10, 'bundle_id', null,
                'net_line_total', (l->>'q')::int * 10)
              || case when l ? 'n' then jsonb_build_object('counted_quantity', (l->>'n')::int) else '{}'::jsonb end
              order by o)
              from jsonb_array_elements(p_lines) with ordinality as e(l, o))),
    'h-' || p_id, p_user) $$;

-- A posted receipt of one line (for the cost at approval).
create function pg_temp.receive(n int, q numeric, c numeric) returns void language plpgsql as $$
declare v_id uuid := gen_random_uuid(); v_line uuid;
begin
  insert into public.goods_receipts (id, receipt_number, status, created_by, posting_date)
  values (v_id, 'GR-S4T-' || left(v_id::text, 8), 'draft', '00000000-0000-4000-8000-0000000d2a01', now());
  insert into public.goods_receipt_lines (receipt_id, variant_id, quantity, sort_order)
  values (v_id, pg_temp.v(n), q, 0) returning id into v_line;
  insert into public.goods_receipt_line_costs (line_id, unit_cost) values (v_line, c);
  perform public.post_goods_receipt(v_id, '00000000-0000-4000-8000-0000000d2a01');
end $$;

-- A hold made at the till (deposit), as create_reservation writes it.
create function pg_temp.hold(p_id uuid, n int, q numeric, agreed numeric, paid numeric, kind text default 'deposit')
returns void language sql as $$
  insert into public.reservations (id, reservation_number, variant_id, quantity, customer_name, customer_phone,
    hold_type, status, agreed_price, paid_amount, created_by)
  values (p_id, 'RES-S4T-' || right(p_id::text, 4), pg_temp.v(n), q, 'Customer', '+994500000000', kind, 'active',
    agreed, paid, '00000000-0000-4000-8000-0000000d2a02') $$;

-- Schema of the package.
select has_column('public', 'counter_sales', 'deposit_amount', 'a counter sale records the deposit paid before it');
select col_default_is('public', 'counter_sales', 'deposit_amount', '0', 'a sale with no deposit has deposit 0');
select has_column('public', 'reservations', 'counter_sale_id', 'a hold links to the sale that collected it');
select has_function('public', 'fulfil_reservation', array['uuid', 'uuid', 'numeric', 'text', 'uuid'],
  'fulfil_reservation takes the payment method of the final payment');

-- AC11: on hand 1, no reservation, a cart of 3: "there are 3" writes +2 by the seller and the sale, in one step.
select pg_temp.stock(1, 1);
select is(pg_temp.sell('00000000-0000-4000-8000-0000000d2c11', '[{"v":1,"q":3,"n":3}]')->>'status', 'posted',
  'AC11: the sale with "there are 3" posts');
select results_eq($$select quantity_delta, reason::text, reference_type, reference_id, actor_id, note
    from public.stock_movements where transaction_id = '00000000-0000-4000-8000-0000000d2c11' order by quantity_delta desc$$,
  $$values (2::numeric(12,3), 'stocktake_correction'::text, 'counter_sale'::text,
            '00000000-0000-4000-8000-0000000d2c11'::text, '00000000-0000-4000-8000-0000000d2a02'::uuid, 'Till correction'::text),
           (-3::numeric(12,3), 'counter_sale'::text, 'counter_sale'::text,
            '00000000-0000-4000-8000-0000000d2c11'::text, '00000000-0000-4000-8000-0000000d2a02'::uuid, null::text)$$,
  'AC11: one +2 stocktake_correction by the seller with the till note, then the sale''s -3');
select is(pg_temp.on_hand(1), 0::numeric, 'AC11: on hand is 0');

-- AC11: N above the cart, or not above on hand, is refused and writes nothing.
select pg_temp.stock(2, 1);
select throws_ok($$select pg_temp.sell('00000000-0000-4000-8000-0000000d2c12', '[{"v":2,"q":3,"n":4}]')$$,
  'ST077', null, 'AC11: "there are 4" for a cart of 3 is refused');
select throws_ok($$select pg_temp.sell('00000000-0000-4000-8000-0000000d2c12', '[{"v":2,"q":3,"n":1}]')$$,
  'ST077', null, 'AC11: "there are 1" with 1 on hand is refused');
select throws_ok($$select pg_temp.sell('00000000-0000-4000-8000-0000000d2c12', '[{"v":0,"q":2,"n":2}]')$$,
  'ST077', null, 'AC11: a correction on a variant that tracks no stock is refused');
select throws_ok($$select pg_temp.sell('00000000-0000-4000-8000-0000000d2c12', '[{"v":2,"q":2,"n":2},{"v":2,"q":1,"n":3}]')$$,
  'ST077', null, 'AC11: two corrections of one item in a sale are refused');
select throws_ok($$select pg_temp.sell('00000000-0000-4000-8000-0000000d2c12', '[{"v":2,"q":3,"n":0}]')$$,
  'ST077', null, 'AC11: "there are 0" is refused');
select is((select count(*) from public.counter_sales where id = '00000000-0000-4000-8000-0000000d2c12'), 0::bigint,
  'AC11: a refused correction saves no sale');
select is(pg_temp.on_hand(2), 1::numeric, 'AC11: and on hand is unchanged');
select is((select count(*) from public.stock_movements where variant_id = pg_temp.v(2)), 1::bigint,
  'AC11: and no movement is written');

-- AC11: when the sale itself fails (still short after the correction), the correction is not kept.
select is(pg_temp.sell('00000000-0000-4000-8000-0000000d2c13', '[{"v":2,"q":3,"n":2}]')->>'status', 'needs_owner',
  'AC11: "there are 2" for a cart of 3 leaves the sale short, so it is held for the owner');
select is((select count(*) from public.stock_movements where transaction_id = '00000000-0000-4000-8000-0000000d2c13'),
  0::bigint, 'AC11: the held sale keeps no correction and no movement');
select is(pg_temp.on_hand(2), 1::numeric, 'AC11: on hand stays 1');

-- AC11: a correction line beside a plain line; corrections only where they are sent.
select pg_temp.stock(6, 4);
select pg_temp.stock(7, 0);
select is(pg_temp.sell('00000000-0000-4000-8000-0000000d2c14', '[{"v":6,"q":2},{"v":7,"q":1,"n":1}]')->>'status',
  'posted', 'AC11: a sale with one corrected line and one plain line posts');
select is((select count(*) from public.stock_movements where transaction_id = '00000000-0000-4000-8000-0000000d2c14'
           and reason = 'stocktake_correction'), 1::bigint, 'AC11: only the corrected line has a correction');
select is((pg_temp.on_hand(6), pg_temp.on_hand(7))::text, '(2.000,0.000)', 'AC11: on hand is 2 and 0');

-- AC12: an item with an active reservation and short on hand: the correction is refused; the sale alone is held.
select pg_temp.stock(3, 1);
select pg_temp.hold('00000000-0000-4000-8000-0000000d2e12', 3, 1, 10, 5);
select throws_ok($$select pg_temp.sell('00000000-0000-4000-8000-0000000d2c21', '[{"v":3,"q":3,"n":3}]')$$,
  'ST078', null, 'AC12: a correction on a reserved item is refused');
select is((select count(*) from public.counter_sales where id = '00000000-0000-4000-8000-0000000d2c21'), 0::bigint,
  'AC12: nothing is saved');
select is(pg_temp.sell('00000000-0000-4000-8000-0000000d2c22', '[{"v":3,"q":3}]')->>'status', 'needs_owner',
  'AC12: the same sale without a correction is held for the owner');
select is((select count(*) from public.stock_movements where transaction_id = '00000000-0000-4000-8000-0000000d2c22'),
  0::bigint, 'AC12: the held sale moved no stock');
select pg_temp.receive(3, 5, 11);
select lives_ok($$select public.post_pending_counter_sale('00000000-0000-4000-8000-0000000d2c22',
    '00000000-0000-4000-8000-0000000d2a01')$$, 'AC12: the owner approves the held sale');
select is((select unit_cost from public.counter_sale_line_costs where sale_id = '00000000-0000-4000-8000-0000000d2c22'),
  10.0000, 'AC12: the line takes its cost at approval (1 at 5 and 5 at 11 average 10)');
select is(pg_temp.on_hand(3), 3::numeric, 'AC12: on hand 6 less 3 is 3');

-- AC13: on hand 3 with 2 reserved: the till takes 2 and the line is marked reservation_override.
select pg_temp.stock(4, 3);
select pg_temp.hold('00000000-0000-4000-8000-0000000d2e13', 4, 2, 20, 0);
select is(pg_temp.sell('00000000-0000-4000-8000-0000000d2c31', '[{"v":4,"q":2}]')->>'status', 'posted',
  'AC13: the till sale of reserved units posts');
select is((select reservation_override from public.counter_sale_lines where sale_id = '00000000-0000-4000-8000-0000000d2c31'),
  true, 'AC13: the line is marked reservation_override');
select is(pg_temp.on_hand(4), 1::numeric, 'AC13: on hand is 1');
select is((select on_hand - (select sum(quantity) from public.reservations where variant_id = pg_temp.v(4) and status = 'active')
           from public.product_variants where id = pg_temp.v(4)), -1::numeric,
  'AC13: the shortfall equals the reserved units the sale took (1 of 2)');
select is((select reserved_quantity from public.product_variant_availability where variant_id = pg_temp.v(4)),
  2::numeric(12,3), 'AC13: the availability view the till lookup reads names the reserved quantity');

-- The payment checks: payments plus the deposit equal the total, checked now rather than at commit.
select lives_ok($$set constraints all immediate$$, 'every sale of this file: payments equal its total');
set constraints all deferred;
create function pg_temp.bad_sale(p_deposit numeric, p_total numeric) returns void language plpgsql as $$
begin
  insert into public.counter_sales (id, payload_hash, sold_at, posting_date, payment_method, total_amount,
    displayed_total, cashier_id, posted_by, status, deposit_amount)
  values (gen_random_uuid(), 'bad', now(), now(), 'cash', p_total, p_total,
    '00000000-0000-4000-8000-0000000d2a01', '00000000-0000-4000-8000-0000000d2a01', 'posted', p_deposit);
  set constraints all immediate;
end $$;
select throws_ok($$select pg_temp.bad_sale(0, 10)$$, 'ST027', null, 'a sale with no payment and no deposit is refused');
select throws_ok($$select pg_temp.bad_sale(5, 10)$$, 'ST027', null, 'a deposit short of the total with no payment is refused');
select throws_ok($$select pg_temp.bad_sale(11, 10)$$, '23514', null, 'a deposit above the total is refused');
select throws_ok($$select pg_temp.bad_sale(-1, 10)$$, '23514', null, 'a negative deposit is refused');
set constraints all deferred;

-- Ledger invariant for every variant of this file.
select is((select count(*) from public.product_variants pv where pv.id::text like '00000000-0000-4000-8000-0000000d2b0%'
           and pv.on_hand <> coalesce((select sum(sm.quantity_delta) from public.stock_movements sm
                                       where sm.variant_id = pv.id), 0)), 0::bigint, 'on hand equals the ledger sum');
select is((select count(*) from public.stock_movements sm left join public.stock_movement_costs smc on smc.movement_id = sm.id
           where sm.variant_id::text like '00000000-0000-4000-8000-0000000d2b0%' and smc.movement_id is null),
  0::bigint, 'every movement has its cost row');
select is((select count(*) from public.product_variants where id::text like '00000000-0000-4000-8000-0000000d2b0%'
           and on_hand < 0), 0::bigint, 'no on hand below 0');
select is(pg_temp.moves() > 0, true, 'the file moved stock');

-- Grants: the changed function stays with the API roles only.
select is(has_function_privilege('store_api', 'public.post_counter_sale(jsonb, text, uuid)', 'EXECUTE'),
  true, 'the store API still calls post_counter_sale');
select is(has_function_privilege('authenticated', 'public.post_counter_sale(jsonb, text, uuid)', 'EXECUTE'),
  false, 'a client cannot call post_counter_sale');

select * from finish();
rollback;
