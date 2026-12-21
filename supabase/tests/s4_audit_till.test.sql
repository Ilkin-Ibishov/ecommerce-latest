-- S4 audit fixes, till and holds (docs/archive/audits/claude-s4-stock-flows-audit-orders-till.md findings 4, 5 and 7, and
-- the note on record_reservation_payment / update_reservation_price).
-- 4. A held till sale is voidable on the Asia/Baku day it was posted (approved); its approval movement takes the
--    time it is posted. The cost it takes at approval (S3, #316) is unchanged.
-- 5. A hold at agreed price 0 can be picked up (a 0.00 payment row, as post_counter_sale writes for a 0 total).
-- 7. A multi-unit pick-up's sale carries the exact line total and the deposit the receipt prints.
-- An order's hold takes no till payment and no price change (ST080).
-- Fixed id prefix 00000000-0000-4000-8000-00000004b...; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000004ba01', 's4at-owner@example.invalid'),
  ('00000000-0000-4000-8000-00000004ba02', 's4at-seller@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-00000004ba01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-00000004ba02';
set local session_replication_role = origin;
update public.site_settings set allow_negative_stock = false where store_id = '00000000-0000-4000-8000-000000000001';

insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-00000004bb00', 'pgtap-s4-audit-till', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-00000004bb0' || n)::uuid, '00000000-0000-4000-8000-00000004bb00', 'S4AT-V' || n, 10, n = 1, true
from generate_series(1, 5) n;
select public.set_opening_cost(('00000000-0000-4000-8000-00000004bb0' || n)::uuid, 5, false) from generate_series(1, 5) n;

create function pg_temp.v(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-00000004bb0' || n)::uuid $$;
create function pg_temp.stock(n int, q numeric) returns void language sql as $$
  select public.set_variant_stock_safe(pg_temp.v(n), q, '00000000-0000-4000-8000-00000004ba01') $$;
create function pg_temp.on_hand(n int) returns numeric language sql as $$
  select on_hand from public.product_variants where id = pg_temp.v(n) $$;
-- A till sale of one line at 10 a unit by the seller.
create function pg_temp.sell(p_id uuid, n int, q int) returns jsonb language sql as $$
  select public.post_counter_sale(jsonb_build_object('id', p_id, 'sold_at', now(), 'payment_method', 'cash', 'note', null,
    'displayed_total', q * 10, 'bundle_discount', 0, 'owner_discount', 0, 'total_amount', q * 10,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', pg_temp.v(n), 'quantity', q,
      'charged_unit_price', 10, 'bundle_id', null, 'net_line_total', q * 10))),
    'h-' || p_id, '00000000-0000-4000-8000-00000004ba02') $$;
-- Moves a sale's column (posting_date or resolved_at) to noon Baku time p_days ago.
create function pg_temp.back_date(p_sale uuid, p_col text, p_days int) returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  execute format('update public.counter_sales set %I = ((date_trunc(''day'', now() at time zone ''Asia/Baku'')
    - make_interval(days => %s) + interval ''12 hours'') at time zone ''Asia/Baku'') where id = %L', p_col, p_days, p_sale);
  set local session_replication_role = origin;
end $$;
create function pg_temp.hold(p_id uuid, n int, q numeric, agreed numeric, paid numeric, kind text default 'deposit')
returns void language sql as $$
  insert into public.reservations (id, reservation_number, variant_id, quantity, customer_name, customer_phone,
    hold_type, status, agreed_price, paid_amount, created_by)
  values (p_id, 'RES-S4AT-' || right(p_id::text, 4), pg_temp.v(n), q, 'Customer', '+994500000000', kind, 'active',
    agreed, paid, '00000000-0000-4000-8000-00000004ba02') $$;

-- Finding 4: held on an earlier day, approved today, voided today.
select pg_temp.stock(1, 0);
select is(pg_temp.sell('00000000-0000-4000-8000-00000004bc41', 1, 1)->>'status', 'needs_owner', 'F4: a short sale is held');
select pg_temp.back_date('00000000-0000-4000-8000-00000004bc41', 'posting_date', 1);
select pg_temp.stock(1, 1);
select lives_ok($$select public.post_pending_counter_sale('00000000-0000-4000-8000-00000004bc41',
    '00000000-0000-4000-8000-00000004ba01')$$, 'F4: the owner approves it today');
select is((select (posting_date at time zone 'Asia/Baku')::date from public.stock_movements
           where transaction_id = '00000000-0000-4000-8000-00000004bc41'), (now() at time zone 'Asia/Baku')::date,
  'F4: the approval movement takes the day it is posted');
select is((select unit_cost from public.counter_sale_line_costs where sale_id = '00000000-0000-4000-8000-00000004bc41'),
  5::numeric, 'F4: the sale still takes its cost at approval');
select is(pg_temp.on_hand(1), 0::numeric, 'F4: its unit left on hand today');
select lives_ok($$select public.void_counter_sale('00000000-0000-4000-8000-00000004bc41', 'wrong customer',
    '00000000-0000-4000-8000-00000004ba01')$$, 'F4: it is voided on the day it was posted');
select is(pg_temp.on_hand(1), 1::numeric, 'F4: the void brings the unit back');

-- Finding 4: approved on an earlier day, voided today: refused, as any sale posted on an earlier day.
select pg_temp.stock(2, 0);
select pg_temp.sell('00000000-0000-4000-8000-00000004bc42', 2, 1);
select pg_temp.stock(2, 1);
select public.post_pending_counter_sale('00000000-0000-4000-8000-00000004bc42', '00000000-0000-4000-8000-00000004ba01');
select pg_temp.back_date('00000000-0000-4000-8000-00000004bc42', 'posting_date', 3);
select pg_temp.back_date('00000000-0000-4000-8000-00000004bc42', 'resolved_at', 1);
select throws_ok($$select public.void_counter_sale('00000000-0000-4000-8000-00000004bc42', 'late',
    '00000000-0000-4000-8000-00000004ba01')$$, 'ST079', null, 'F4: a sale approved on an earlier day is not voided');
select is((select status from public.counter_sales where id = '00000000-0000-4000-8000-00000004bc42'), 'posted',
  'F4: it stays posted');

-- Finding 5: a hold at agreed price 0 is picked up.
select pg_temp.stock(3, 1);
select pg_temp.hold('00000000-0000-4000-8000-00000004be05', 3, 1, 0, 0);
select lives_ok($$select public.fulfil_reservation('00000000-0000-4000-8000-00000004be05',
    '00000000-0000-4000-8000-00000004ba02', 0, 'cash')$$, 'F5: a hold at price 0 is picked up');
select results_eq($$select cs.total_amount, cs.deposit_amount, p.method, p.amount from public.counter_sales cs
    join public.reservations r on r.counter_sale_id = cs.id join public.counter_sale_payments p on p.sale_id = cs.id
    where r.id = '00000000-0000-4000-8000-00000004be05'$$,
  $$values (0.00::numeric(12,2), 0.00::numeric(12,2), 'cash'::text, 0.00::numeric(12,2))$$,
  'F5: one sale of 0.00 with one 0.00 payment row');
select is(pg_temp.on_hand(3), 0::numeric, 'F5: its unit left on hand');

-- Finding 7: a pick-up of 3 units at 10.00 with 4.00 paid before: the line carries 10.00, the sale the deposit.
select pg_temp.stock(4, 3);
select pg_temp.hold('00000000-0000-4000-8000-00000004be07', 4, 3, 10, 4);
select public.fulfil_reservation('00000000-0000-4000-8000-00000004be07', '00000000-0000-4000-8000-00000004ba02', 6, 'cash');
select results_eq($$select l.quantity, l.charged_unit_price, l.net_line_total, cs.total_amount, cs.deposit_amount
    from public.counter_sales cs join public.counter_sale_lines l on l.sale_id = cs.id
    join public.reservations r on r.counter_sale_id = cs.id where r.id = '00000000-0000-4000-8000-00000004be07'$$,
  $$values (3, 3.33::numeric(10,2), 10.00::numeric(12,2), 10.00::numeric(12,2), 4.00::numeric(12,2))$$,
  'F7: the line keeps the exact total 10.00 (3.33 a unit shown) and the sale the 4.00 deposit');
select is((select sum(p.amount) from public.counter_sale_payments p join public.reservations r on r.counter_sale_id = p.sale_id
           where r.id = '00000000-0000-4000-8000-00000004be07'), 6.00::numeric, 'F7: the pick-up day takes only the 6.00 balance');

-- An order's hold takes no till payment and no price change.
select pg_temp.hold('00000000-0000-4000-8000-00000004be08', 5, 1, 10, 0, 'order_hold');
select throws_ok($$select public.record_reservation_payment('00000000-0000-4000-8000-00000004be08', 5,
    '00000000-0000-4000-8000-00000004ba02')$$, 'ST080', null, 'an order''s hold takes no deposit payment');
select throws_ok($$select public.update_reservation_price('00000000-0000-4000-8000-00000004be08', 5,
    '00000000-0000-4000-8000-00000004ba01')$$, 'ST080', null, 'an order''s hold takes no price change');
select is((select row(paid_amount, agreed_price)::text from public.reservations where id = '00000000-0000-4000-8000-00000004be08'),
  '(0.00,10.00)', 'the order''s hold is unchanged');
select pg_temp.hold('00000000-0000-4000-8000-00000004be09', 5, 1, 10, 0);
select lives_ok($$select public.record_reservation_payment('00000000-0000-4000-8000-00000004be09', 5,
    '00000000-0000-4000-8000-00000004ba02')$$, 'a deposit hold still takes a payment');

select lives_ok($$set constraints all immediate$$, 'every sale of this file: payments plus deposit equal its total');
set constraints all deferred;
select is_empty($$select pv.id from public.product_variants pv where pv.id::text like '00000000-0000-4000-8000-00000004bb%'
  and pv.on_hand <> coalesce((select sum(quantity_delta) from public.stock_movements sm where sm.variant_id = pv.id), 0)$$,
  'on hand equals the ledger');

select * from finish();
rollback;
