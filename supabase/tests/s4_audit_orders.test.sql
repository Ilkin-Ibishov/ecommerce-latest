-- S4 audit fixes, orders (docs/archive/audits/claude-s4-stock-flows-audit-orders-till.md findings 1, 3 and 6).
-- 1. Units "with the courier" follow what courier assignment took out (the order's online_sale movements), not
--    whether the variant tracks stock at cancel or delivery time; both directions, cancel and refused lines.
-- 3. "Not returned" amounts add up to the line total however the units are marked.
-- 6. set_order_status_with_fee sets the fee and the status in one transaction: a refused assignment keeps the fee.
-- Fixed id prefix 00000000-0000-4000-8000-00000004a...; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000004aa01', 's4af-owner@example.invalid'),
  ('00000000-0000-4000-8000-00000004aa03', 's4af-buyer@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-00000004aa01';
set local session_replication_role = origin;
update public.site_settings set allow_negative_stock = false where store_id = '00000000-0000-4000-8000-000000000001';

-- V1, V3, V5, V6, V7 track stock; V2 and V4 do not (yet).
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-00000004ab00', 'pgtap-s4-audit-orders', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-00000004ab0' || n)::uuid, '00000000-0000-4000-8000-00000004ab00', 'S4AF-V' || n, 10,
       n = 1, n not in (2, 4)
from generate_series(1, 7) n;
select public.set_opening_cost(('00000000-0000-4000-8000-00000004ab0' || n)::uuid, 4, false) from unnest(array[1, 3, 5, 6, 7]) n;
insert into public.stock_movements (variant_id, quantity_delta, reason)
select ('00000000-0000-4000-8000-00000004ab0' || n)::uuid, q, 'opening_balance'
from (values (1, 3), (3, 2), (5, 3), (6, 3), (7, 1)) s(n, q);

create function pg_temp.v(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-00000004ab0' || n)::uuid $$;
create function pg_temp.o(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-00000004ac0' || n)::uuid $$;
-- One order of one line: variant n, q units, line total t, delivery fee (5 unless given, null for none yet).
create function pg_temp.place(p_order int, p_v int, p_q int, p_t numeric, p_fee numeric default 5) returns uuid
language sql as $$
  select public.place_order(pg_temp.o(p_order), '00000000-0000-4000-8000-00000004aa03', 'Buyer S4', '+994500000004', 'Baku',
    p_t, 0, p_t + coalesce(p_fee, 0), jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-00000004ab00',
      'variant_id', pg_temp.v(p_v), 'quantity', p_q, 'product_price_snapshot', 1, 'product_title_snapshot', 'S4 item',
      'line_total', p_t)), null, p_fee, null) $$;
create function pg_temp.walk(p_order int, p_to text[], p_refused jsonb default null) returns void language plpgsql as $$
declare s text; begin
  foreach s in array p_to loop
    perform public.set_order_status(pg_temp.o(p_order), s::public.order_status, '00000000-0000-4000-8000-00000004aa01',
      case when s = 'delivered' then p_refused end);
  end loop; end $$;
create function pg_temp.item(p_order int) returns uuid language sql as $$
  select id from public.order_items where order_id = pg_temp.o(p_order) $$;
create function pg_temp.refuse(p_order int, p_q int) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('item_id', pg_temp.item(p_order), 'quantity', p_q)) $$;
create function pg_temp.out_units(p_order int) returns int language sql as $$
  select coalesce(sum(quantity), 0)::int from public.order_courier_events where order_id = pg_temp.o(p_order) and kind = 'out' $$;
create function pg_temp.track(p_v int, p_on boolean) returns void language sql as $$
  update public.product_variants set track_stock = p_on where id = pg_temp.v(p_v) $$;
create function pg_temp.on_hand(p_v int) returns numeric language sql as $$
  select on_hand from public.product_variants where id = pg_temp.v(p_v) $$;

-- Finding 1a: tracked at assignment, tracking turned off, cancelled: the 3 units that left are with the courier.
select pg_temp.place(1, 1, 3, 30);
select pg_temp.walk(1, array['phone_verified', 'ready_for_dispatch']);
select is(pg_temp.on_hand(1), 0::numeric, 'F1a: assignment took the 3 units out');
select lives_ok($$select pg_temp.track(1, false)$$, 'F1a: the owner turns tracking off at on hand 0');
select lives_ok($$select pg_temp.walk(1, array['cancelled'])$$, 'F1a: the order is cancelled');
select is(pg_temp.out_units(1), 3, 'F1a: the 3 units assignment took out are with the courier');
select lives_ok($$select public.mark_courier_units_not_returned(pg_temp.item(1), 1, '00000000-0000-4000-8000-00000004aa01')$$,
  'F1a: the owner can mark one not returned');
select throws_ok($$select public.receive_courier_units(pg_temp.item(1), 1, '00000000-0000-4000-8000-00000004aa01')$$,
  'ST030', null, 'F1a: a unit of an item that no longer tracks stock is not received into stock');

-- Finding 1b: not tracked at assignment, tracking turned on, cancelled: nothing left on hand, nothing is out.
select pg_temp.place(2, 2, 2, 20);
select pg_temp.walk(2, array['phone_verified', 'ready_for_dispatch']);
select is((select count(*)::int from public.stock_movements where reference_id = pg_temp.o(2)::text), 0,
  'F1b: assignment of an untracked line moves nothing');
select lives_ok($$select pg_temp.track(2, true)$$, 'F1b: the owner turns tracking on');
select lives_ok($$select pg_temp.walk(2, array['cancelled'])$$, 'F1b: the order is cancelled');
select is(pg_temp.out_units(2), 0, 'F1b: no unit is with the courier');
select throws_ok($$select public.receive_courier_units(pg_temp.item(2), 2, '00000000-0000-4000-8000-00000004aa01')$$,
  'ST072', null, 'F1b: nothing can be received into stock');
select is(pg_temp.on_hand(2), 0::numeric, 'F1b: on hand stays 0');

-- Finding 1, refused lines at delivery follow assignment the same way.
select pg_temp.place(3, 3, 2, 20);
select pg_temp.walk(3, array['phone_verified', 'ready_for_dispatch', 'shipped']);
select pg_temp.track(3, false);
select lives_ok($$select pg_temp.walk(3, array['delivered'], pg_temp.refuse(3, 1))$$,
  'F1a: a line taken out at assignment can be refused after tracking was turned off');
select is(pg_temp.out_units(3), 1, 'F1a: its refused unit is with the courier');
select pg_temp.place(4, 4, 2, 20);
select pg_temp.walk(4, array['phone_verified', 'ready_for_dispatch', 'shipped']);
select pg_temp.track(4, true);
select throws_ok($$select pg_temp.walk(4, array['delivered'], pg_temp.refuse(4, 1))$$, 'ST071', null,
  'F1b: a line assignment did not take out cannot be refused into the courier''s hands');
select is(pg_temp.out_units(4), 0, 'F1b: nothing is with the courier');

-- Finding 3: marking 1 unit three times owes the line total, 10.00 and 0.05.
select pg_temp.place(5, 5, 3, 10);
select pg_temp.walk(5, array['phone_verified', 'ready_for_dispatch', 'cancelled']);
select public.mark_courier_units_not_returned(pg_temp.item(5), 1, '00000000-0000-4000-8000-00000004aa01') from generate_series(1, 3);
select is((select array_agg(amount order by amount) from public.order_courier_events
           where item_id = pg_temp.item(5) and kind = 'not_returned'), array[3.33, 3.33, 3.34]::numeric[],
  'F3: each marking owes the cumulative share less what is already owed');
select is((select owed_amount from public.order_courier_balances where item_id = pg_temp.item(5)), 10.00::numeric(12,2),
  'F3: 10.00 for 3 units marked one by one owes 10.00');
select pg_temp.place(6, 6, 3, 0.05);
select pg_temp.walk(6, array['phone_verified', 'ready_for_dispatch', 'cancelled']);
select public.mark_courier_units_not_returned(pg_temp.item(6), 1, '00000000-0000-4000-8000-00000004aa01') from generate_series(1, 3);
select is((select owed_amount from public.order_courier_balances where item_id = pg_temp.item(6)), 0.05::numeric(12,2),
  'F3: 0.05 for 3 units marked one by one owes 0.05, not more than the line');
select ok((select bool_and(amount >= 0) from public.order_courier_events where item_id = pg_temp.item(6) and kind = 'not_returned'),
  'F3: no marking owes a negative amount');

-- Finding 6: the fee and the status change in one transaction; a refused assignment changes nothing.
select pg_temp.place(7, 7, 1, 10, null);
select public.set_order_status(pg_temp.o(7), 'phone_verified', '00000000-0000-4000-8000-00000004aa01');
select public.set_variant_stock_safe(pg_temp.v(7), 0, '00000000-0000-4000-8000-00000004aa01');
create temp table s4af_before as select delivery_fee_azn, total_azn, status::text from public.orders where id = pg_temp.o(7);
select is((select delivery_fee_azn from s4af_before), null::numeric, 'F6: the order has no fee yet');
select throws_ok($$select * from public.set_order_status_with_fee(pg_temp.o(7), 'ready_for_dispatch',
    '00000000-0000-4000-8000-00000004aa01', 5)$$, 'ST070', null, 'F6: assignment short of on hand is refused');
select results_eq($$select delivery_fee_azn, total_azn, status::text from public.orders where id = pg_temp.o(7)$$,
  $$select * from s4af_before$$, 'F6: the fee, the total and the status are unchanged');
select is((select count(*)::int from public.audit_log where entity_id = pg_temp.o(7) and action = 'set_delivery_fee'), 0,
  'F6: no fee change is logged');
select public.set_variant_stock_safe(pg_temp.v(7), 1, '00000000-0000-4000-8000-00000004aa01');
select results_eq($$select old_fee, new_fee, old_status, new_status from public.set_order_status_with_fee(pg_temp.o(7),
    'ready_for_dispatch', '00000000-0000-4000-8000-00000004aa01', 5)$$,
  $$values (null::numeric, 5::numeric, 'phone_verified'::text, 'ready_for_dispatch'::text)$$,
  'F6: with stock on hand the fee and the assignment go through together');
select is((select delivery_fee_azn from public.orders where id = pg_temp.o(7)), 5.00::numeric(10,2), 'F6: the fee is set');
select is(has_function_privilege('authenticated',
  'public.set_order_status_with_fee(uuid, public.order_status, uuid, numeric, jsonb)', 'EXECUTE'), false,
  'F6: a signed-in client cannot call it');
select is(has_function_privilege('store_api',
  'public.set_order_status_with_fee(uuid, public.order_status, uuid, numeric, jsonb)', 'EXECUTE'), true,
  'F6: the store API can');

select is_empty($$select pv.id from public.product_variants pv where pv.id::text like '00000000-0000-4000-8000-00000004ab%'
  and pv.on_hand <> coalesce((select sum(quantity_delta) from public.stock_movements sm where sm.variant_id = pv.id), 0)$$,
  'on hand equals the ledger');

select * from finish();
rollback;
