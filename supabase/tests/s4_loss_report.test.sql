-- Slice S4 WP3 (docs/archive/tasks/s4-stock-flows.md AC 21; rules §3 loss report): per staff member and kind, till
-- corrections, stocktake corrections down and up, write-offs by reason, voided till sales (on the seller's row) and
-- courier items not returned or waived (on the courier row, actor null), for Baku dates Monday to Sunday (G-S4-6).
-- The week 2026-01-05..11 is set on the rows directly (G-S4-2), so other data in the store stays out of it.
-- Fixed id prefix 00000000-0000-4000-8000-0000000d35...; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000d35a1', 's4-loss-owner@example.invalid'),
  ('00000000-0000-4000-8000-0000000d35a2', 's4-loss-seller@example.invalid'),
  ('00000000-0000-4000-8000-0000000d35a3', 's4-loss-buyer@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000d35a1';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000d35a2';
set local session_replication_role = origin;
update public.site_settings set allow_negative_stock = false where store_id = '00000000-0000-4000-8000-000000000001';

insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000d35b0', 'pgtap-s4-loss', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-0000000d35b' || n)::uuid, '00000000-0000-4000-8000-0000000d35b0', 'S4L-V' || n, 10, n = 1, true
from generate_series(1, 6) n;
select public.set_opening_cost(('00000000-0000-4000-8000-0000000d35b' || n)::uuid, 5, false) from generate_series(1, 6) n;

create function pg_temp.v(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000000d35b' || n)::uuid $$;
create function pg_temp.stock(n int, q numeric) returns void language sql as $$
  select null::void from public.set_variant_stock_safe(pg_temp.v(n), q, '00000000-0000-4000-8000-0000000d35a1') $$;
create function pg_temp.sell(p_id uuid, n int, q int, p_counted int default null) returns text language sql as $$
  select public.post_counter_sale(jsonb_build_object(
    'id', p_id, 'sold_at', now(), 'payment_method', 'cash', 'note', null,
    'displayed_total', q * 10, 'bundle_discount', 0, 'owner_discount', 0, 'total_amount', q * 10,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', pg_temp.v(n), 'quantity', q,
      'charged_unit_price', 10, 'bundle_id', null, 'net_line_total', q * 10)
      || case when p_counted is null then '{}'::jsonb else jsonb_build_object('counted_quantity', p_counted) end)),
    'h-' || p_id, '00000000-0000-4000-8000-0000000d35a2')->>'status' $$;
create function pg_temp.write_off(n int, q numeric, p_note text) returns void language sql as $$
  insert into public.stock_movements (variant_id, quantity_delta, reason, reference_type, actor_id, note)
  values (pg_temp.v(n), -q, 'damage_write_off', 'manual', '00000000-0000-4000-8000-0000000d35a1', p_note) $$;
create function pg_temp.report(p_from date, p_to date) returns setof record language sql as $$
  select r.actor_id, r.kind, r.reason, r.units, r.value from public.get_loss_report(p_from, p_to) r
  where r.actor_id is null or r.actor_id::text like '00000000-0000-4000-8000-0000000d35a%' $$;

select pg_temp.stock(1, 1);
select pg_temp.stock(2, 5);
select pg_temp.stock(3, 1);
select pg_temp.stock(4, 10);
select pg_temp.stock(5, 5);
select pg_temp.stock(6, 2);

-- The seller corrects the till ("there are 3" with 1 on hand: +2) and makes a sale the owner voids.
select is(pg_temp.sell('00000000-0000-4000-8000-0000000d35c1', 1, 3, 3), 'posted', 'a till sale with a correction of +2');
select is(pg_temp.sell('00000000-0000-4000-8000-0000000d35c2', 5, 3), 'posted', 'a till sale of 3 at 10');
select public.void_counter_sale('00000000-0000-4000-8000-0000000d35c2', 'wrong item', '00000000-0000-4000-8000-0000000d35a1');

-- The owner counts v2 down by 2 and v3 up by 1.
insert into public.stocktakes (id, title, created_by) values
  ('00000000-0000-4000-8000-0000000d35d1', 'S4 loss count', '00000000-0000-4000-8000-0000000d35a1');
insert into public.stocktake_lines (stocktake_id, variant_id, counter_id, counted_quantity) values
  ('00000000-0000-4000-8000-0000000d35d1', pg_temp.v(2), '00000000-0000-4000-8000-0000000d35a2', 3),
  ('00000000-0000-4000-8000-0000000d35d1', pg_temp.v(3), '00000000-0000-4000-8000-0000000d35a2', 2);
select public.post_stocktake('00000000-0000-4000-8000-0000000d35d1', '00000000-0000-4000-8000-0000000d35a1');

-- Write-offs with a reason code, with and without text, and one with an old free-text note.
select pg_temp.write_off(4, 1, 'damaged: dropped at the door');
select pg_temp.write_off(4, 2, 'expired');
select pg_temp.write_off(4, 1, 'broken');
select pg_temp.write_off(4, 1, 'lost');
select pg_temp.write_off(4, 1, 'lost: next week');

-- An order cancelled at courier assignment: 2 units with the courier, 1 marked not returned and its 10 waived.
select public.place_order('00000000-0000-4000-8000-0000000d35e1', '00000000-0000-4000-8000-0000000d35a3', 'Buyer', '+994500000035',
  'Baku', 20, 0, 25, jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-0000000d35b0',
    'variant_id', pg_temp.v(6), 'quantity', 2, 'product_price_snapshot', 10, 'product_title_snapshot', 'S4 loss',
    'line_total', 20)), null, 5, null);
select count(*) from public.set_order_status('00000000-0000-4000-8000-0000000d35e1', 'phone_verified', '00000000-0000-4000-8000-0000000d35a1');
select count(*) from public.set_order_status('00000000-0000-4000-8000-0000000d35e1', 'ready_for_dispatch', '00000000-0000-4000-8000-0000000d35a1');
select count(*) from public.set_order_status('00000000-0000-4000-8000-0000000d35e1', 'cancelled', '00000000-0000-4000-8000-0000000d35a1');
select public.mark_courier_units_not_returned((select id from public.order_items where order_id = '00000000-0000-4000-8000-0000000d35e1'),
  1, '00000000-0000-4000-8000-0000000d35a1');
select public.waive_courier_owed((select id from public.order_items where order_id = '00000000-0000-4000-8000-0000000d35e1'),
  'courier paid in kind', '00000000-0000-4000-8000-0000000d35a1');

-- Move everything into Wednesday 2026-01-07 (Baku); the two "lost" write-offs straddle the week's end.
set local session_replication_role = replica;
update public.stock_movements set posting_date = '2026-01-07 12:00+04', created_at = '2026-01-07 12:00+04'
where variant_id::text like '00000000-0000-4000-8000-0000000d35b%';
update public.stock_movements set posting_date = '2026-01-11 23:30+04' where variant_id = pg_temp.v(4) and note = 'lost';
update public.stock_movements set posting_date = '2026-01-12 00:30+04' where variant_id = pg_temp.v(4) and note = 'lost: next week';
update public.counter_sales set voided_at = '2026-01-07 13:00+04' where id = '00000000-0000-4000-8000-0000000d35c2';
update public.order_courier_events set created_at = '2026-01-07 14:00+04' where order_id = '00000000-0000-4000-8000-0000000d35e1';
set local session_replication_role = origin;

-- The report runs as store_api for the request's store (the API sends it).
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';
select has_function('public', 'get_loss_report', array['date', 'date'], 'the loss report reads Baku dates');
select results_eq($$select kind, reason, units, value from pg_temp.report('2026-01-05', '2026-01-11')
      as r(actor_id uuid, kind text, reason text, units numeric, value numeric)
    where actor_id = '00000000-0000-4000-8000-0000000d35a2' order by kind$$,
  $$values ('till_correction'::text, null::text, 2::numeric, 10::numeric), ('void', null, 3, 30)$$,
  'AC21: the seller''s row: +2 till correction at cost 10, and the voided sale of 3 units at its amount 30');
select results_eq($$select kind, reason, units, value from pg_temp.report('2026-01-05', '2026-01-11')
      as r(actor_id uuid, kind text, reason text, units numeric, value numeric)
    where actor_id = '00000000-0000-4000-8000-0000000d35a1' order by kind, reason$$,
  $$values ('stocktake_down'::text, null::text, 2::numeric, 10::numeric), ('stocktake_up', null, 1, 5),
           ('write_off', 'damaged', 1, 5), ('write_off', 'expired', 2, 10), ('write_off', 'lost', 1, 5),
           ('write_off', 'other', 1, 5)$$,
  'AC21: the owner''s row: counts down and up, write-offs by reason (old notes as other), in the week only');
select results_eq($$select kind, reason, units, value from pg_temp.report('2026-01-05', '2026-01-11')
      as r(actor_id uuid, kind text, reason text, units numeric, value numeric) where actor_id is null order by kind$$,
  $$values ('courier_not_returned'::text, null::text, 1::numeric, 10::numeric), ('courier_waived', null, 0, 10)$$,
  'AC21: the courier row: 1 unit not returned owed 10, and 10 waived');
select is((select sum(value) from pg_temp.report('2026-01-05', '2026-01-11')
      as r(actor_id uuid, kind text, reason text, units numeric, value numeric)
    where kind in ('till_correction', 'stocktake_down', 'stocktake_up', 'write_off')),
  (select sum(smc.total_cost) from public.stock_movements sm join public.stock_movement_costs smc on smc.movement_id = sm.id
    where sm.variant_id::text like '00000000-0000-4000-8000-0000000d35b%'
      and sm.posting_date >= '2026-01-05 00:00+04' and sm.posting_date < '2026-01-12 00:00+04'
      and (sm.reason = 'damage_write_off' or (sm.reason = 'stocktake_correction' and sm.reference_type in ('stocktake', 'counter_sale')))),
  'AC21: the movement values equal the period''s cost rows');
select is((select sum(units) from pg_temp.report('2026-01-12', '2026-01-18')
      as r(actor_id uuid, kind text, reason text, units numeric, value numeric) where kind = 'write_off'),
  1::numeric, 'AC21: the write-off at 00:30 Baku on Monday 12 falls in the next week');
select is((select count(*)::int from pg_temp.report('2025-12-29', '2026-01-04')
      as r(actor_id uuid, kind text, reason text, units numeric, value numeric)), 0, 'the week before is empty');
select ok(not exists (select 1 from pg_temp.report('2026-01-05', '2026-01-11')
      as r(actor_id uuid, kind text, reason text, units numeric, value numeric)
    where kind = 'write_off' and reason not in ('damaged', 'lost', 'expired', 'sample_gift', 'personal_use', 'decor', 'other')),
  'AC21: write-off reasons are the six codes or other, never theft');

-- The report reads only the request's store.
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-0000000d35f0"}';
select is((select count(*)::int from pg_temp.report('2026-01-05', '2026-01-11')
      as r(actor_id uuid, kind text, reason text, units numeric, value numeric)), 0, 'another store''s request sees no row');
reset request.jwt.claims;
select is((select count(*)::int from public.get_loss_report('2026-01-05', '2026-01-11')), 0,
  'a call with no store reads nothing');
select ok(has_function_privilege('store_api', 'public.get_loss_report(date, date)', 'execute')
    and not has_function_privilege('anon', 'public.get_loss_report(date, date)', 'execute')
    and not has_function_privilege('authenticated', 'public.get_loss_report(date, date)', 'execute'),
  'only store_api (and service_role) may run the report');

select * from finish();
rollback;
