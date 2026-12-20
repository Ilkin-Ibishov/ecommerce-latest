-- Slice S4 WP4 (docs/archive/tasks/s4-stock-flows.md AC 25): verify_stock_integrity reports a broken state, so a count of 0
-- elsewhere means something. Each break is made with triggers off (session_replication_role = replica) inside this
-- file's transaction. Variant ids use the prefix 00000000-0000-4000-8000-000000047. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000047a01', 's4i-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000047a03', 's4i-buyer@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000047a01';
set local session_replication_role = origin;

insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000047b00', 'pgtap-s4-integrity', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-000000047b0' || n)::uuid, '00000000-0000-4000-8000-000000047b00', 'S4I-V' || n, 10,
       n = 1, true
from generate_series(1, 3) n;
select public.set_opening_cost(('00000000-0000-4000-8000-000000047b0' || n)::uuid, 4) from generate_series(1, 3) n;
insert into public.stock_movements (variant_id, quantity_delta, reason)
select ('00000000-0000-4000-8000-000000047b0' || n)::uuid, 5, 'manual_adjustment' from generate_series(1, 3) n;

-- The check under the default store's claims (it runs as store_api and reads only that store), restoring the
-- caller's claims afterwards.
create function pg_temp.integrity() returns table (o_variant_id uuid, o_check_name text, o_actual numeric)
language plpgsql as $$
declare v_old text := current_setting('request.jwt.claims', true);
begin
  perform set_config('request.jwt.claims',
    json_build_object('role', 'store_api', 'store_id', '00000000-0000-4000-8000-000000000001')::text, true);
  return query select i.variant_id, i.check_name, i.actual_value from public.verify_stock_integrity() i
    where i.variant_id::text like '00000000-0000-4000-8000-000000047b%';
  perform set_config('request.jwt.claims', coalesce(v_old, ''), true);
end $$;

-- A call that names no store is refused instead of reading nothing.
select throws_ok($$select * from public.verify_stock_integrity()$$, '42501', null,
  'without a store in the claims the check is refused, not empty');
select is((select count(*)::int from pg_temp.integrity()), 0, 'a sound ledger reports nothing');
select is(current_setting('request.jwt.claims', true), '', 'the helper puts the caller''s claims back');

-- 1. On hand moved without a movement.
set local session_replication_role = replica;
update public.product_variants set on_hand = on_hand + 2 where id = '00000000-0000-4000-8000-000000047b01';
set local session_replication_role = origin;
select results_eq($$select o_check_name, o_actual from pg_temp.integrity() where o_variant_id = '00000000-0000-4000-8000-000000047b01'
    and o_check_name = 'ledger_vs_on_hand'$$,
  $$values ('ledger_vs_on_hand'::text, 7::numeric)$$, 'on hand 7 against a ledger of 5 is reported');
select is((select count(*)::int from pg_temp.integrity() where o_variant_id <> '00000000-0000-4000-8000-000000047b01'), 0,
  'the other variants are not reported');

-- 2. A movement with no cost row.
set local session_replication_role = replica;
insert into public.stock_movements (id, variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000000047e01', '00000000-0000-4000-8000-000000047b02', 1, 'manual_adjustment');
set local session_replication_role = origin;
select is((select count(*)::int from pg_temp.integrity() where o_variant_id = '00000000-0000-4000-8000-000000047b02'
  and o_check_name = 'unvalued_movement'), 1, 'a movement without a cost row is reported');

-- 3. An order whose hold is still active after it left phone_verified.
select public.place_order('00000000-0000-4000-8000-000000047c01', '00000000-0000-4000-8000-000000047a03', 'Buyer S4I',
  '+994500000047', 'Baku', 20, 0, 20,
  jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000000047b00',
    'variant_id', '00000000-0000-4000-8000-000000047b03', 'quantity', 2, 'product_price_snapshot', 10,
    'product_title_snapshot', 'S4I item', 'variant_title_snapshot', null, 'sku_snapshot', 'S4I-V3', 'line_total', 20)),
  null, 0, null);
select is((select count(*)::int from pg_temp.integrity()
  where o_variant_id = '00000000-0000-4000-8000-000000047b03'), 0, 'a placed order with its hold is sound');
set local session_replication_role = replica;
update public.orders set status = 'shipped' where id = '00000000-0000-4000-8000-000000047c01';
set local session_replication_role = origin;
select results_eq($$select o_check_name, o_actual from pg_temp.integrity() where o_variant_id = '00000000-0000-4000-8000-000000047b03'$$,
  $$values ('order_hold_past_phone_verified'::text, 2::numeric)$$,
  'an active order hold on a shipped order is reported with its units');
set local session_replication_role = replica;
update public.orders set status = 'cancelled' where id = '00000000-0000-4000-8000-000000047c01';
set local session_replication_role = origin;
select is((select count(*)::int from pg_temp.integrity() where o_check_name = 'order_hold_past_phone_verified'), 1,
  'an active order hold on a cancelled order is reported too');
set local session_replication_role = replica;
update public.orders set status = 'phone_verified' where id = '00000000-0000-4000-8000-000000047c01';
set local session_replication_role = origin;
select is((select count(*)::int from pg_temp.integrity() where o_check_name = 'order_hold_past_phone_verified'), 0,
  'a hold on a phone-verified order is not reported');

-- 4. More units back from the courier than went out.
set local session_replication_role = replica;
insert into public.order_courier_events (order_id, item_id, kind, quantity, amount, actor_id)
select oi.order_id, oi.id, 'not_returned', 1, 10, '00000000-0000-4000-8000-000000047a01'
from public.order_items oi where oi.order_id = '00000000-0000-4000-8000-000000047c01';
set local session_replication_role = origin;
select results_eq($$select o_check_name, o_actual from pg_temp.integrity()
    where o_check_name = 'courier_outstanding_negative'$$,
  $$values ('courier_outstanding_negative'::text, -1::numeric)$$, 'a line with -1 units with the courier is reported');
insert into public.order_courier_events (order_id, item_id, kind, quantity, actor_id)
select oi.order_id, oi.id, 'out', 1, '00000000-0000-4000-8000-000000047a01'
from public.order_items oi where oi.order_id = '00000000-0000-4000-8000-000000047c01';
select is((select count(*)::int from pg_temp.integrity() where o_check_name = 'courier_outstanding_negative'), 0,
  'once as many units went out as came back the line is sound');

select * from finish();
rollback;
