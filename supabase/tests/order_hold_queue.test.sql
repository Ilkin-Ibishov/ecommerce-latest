-- #441: order_hold_queue lists active holds in the order units go out (oldest order first, every hold kind
-- competing), and order_marks.short_units counts the units of an open order that on hand no longer covers.
-- Variant ids use the prefix 00000000-0000-4000-8000-000000441. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000441a01', 'hq-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000441a03', 'hq-buyer@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin' where id = '00000000-0000-4000-8000-000000441a01';
set local session_replication_role = origin;
update public.site_settings set allow_negative_stock = false where store_id = '00000000-0000-4000-8000-000000000001';

-- Tracked variants V1..V3 and V4 that tracks no stock.
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000441b00', 'pgtap-hold-queue', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-000000441b0' || n)::uuid, '00000000-0000-4000-8000-000000441b00',
       'HQ-V' || n, 10, n = 1, n <> 4
from generate_series(1, 4) n;
select public.set_opening_cost(pv.id, 1) from public.product_variants pv
where pv.product_id = '00000000-0000-4000-8000-000000441b00' and pv.track_stock;
insert into public.stock_movements (variant_id, quantity_delta, reason)
select ('00000000-0000-4000-8000-000000441b0' || s.n)::uuid, s.q, 'manual_adjustment'
from (values (1, 5), (2, 2), (3, 1)) s(n, q);

-- An online order of one line through place_order, placed at p_at (one transaction shares one now()), and confirmed
-- by phone (its holds stay active) so the cap of 3 pending orders per buyer does not apply.
create function pg_temp.place(p_id uuid, p_variant uuid, p_qty int, p_at timestamptz) returns uuid language plpgsql as $$
begin
  perform public.place_order(p_id, '00000000-0000-4000-8000-000000441a03', 'Buyer HQ',
    '+994500000441', 'Baku',
    p_qty * 10, 0, p_qty * 10 + 5,
    jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000000441b00', 'variant_id', p_variant,
      'quantity', p_qty, 'product_price_snapshot', 10, 'product_title_snapshot', 'HQ item', 'variant_title_snapshot', null,
      'sku_snapshot', null, 'line_total', p_qty * 10)), null, 5, null);
  set local session_replication_role = replica;
  update public.orders set created_at = p_at where id = p_id;
  set local session_replication_role = origin;
  perform public.set_order_status(p_id, 'phone_verified', '00000000-0000-4000-8000-000000441a01');
  return p_id;
end $$;
create function pg_temp.short(p_order uuid) returns integer language sql as $$
  select m.short_units from public.order_marks m where m.order_id = p_order $$;
create function pg_temp.take(p_variant uuid, p_qty int) returns void language sql as $$
  insert into public.stock_movements (variant_id, quantity_delta, reason) values (p_variant, -p_qty, 'manual_adjustment') $$;

-- Schema and access.
select has_view('public', 'order_hold_queue', 'the hold queue view exists');
select is((select c.reloptions from pg_class c where c.oid = 'public.order_hold_queue'::regclass),
  array['security_invoker=true'], 'the hold queue reads under the caller''s RLS');
select is(has_table_privilege('authenticated', 'public.order_hold_queue', 'SELECT'), true, 'staff screens may read it');
select is(has_table_privilege('anon', 'public.order_hold_queue', 'SELECT'), false, 'anon may not');
select has_column('public', 'order_marks', 'short_units', 'order_marks carries short_units');

-- V1 on hand 5: order A (older) holds 3, order B (newer) holds 2. Both are covered.
select pg_temp.place('00000000-0000-4000-8000-000000441c0a', '00000000-0000-4000-8000-000000441b01', 3, now() - interval '2 hours');
select pg_temp.place('00000000-0000-4000-8000-000000441c0b', '00000000-0000-4000-8000-000000441b01', 2, now() - interval '1 hour');
-- The holds' own times say the opposite of the orders' times, as when order A was edited after B was placed and
-- its holds were taken again: the queue still follows the orders.
set local session_replication_role = replica;
update public.reservations r set created_at = now() + interval '1 hour' from public.order_items oi
where oi.id = r.order_item_id and oi.order_id = '00000000-0000-4000-8000-000000441c0a';
update public.reservations r set created_at = now() - interval '5 hours' from public.order_items oi
where oi.id = r.order_item_id and oi.order_id = '00000000-0000-4000-8000-000000441c0b';
set local session_replication_role = origin;
select is((select q.held_before from public.order_hold_queue q
  where q.order_id = '00000000-0000-4000-8000-000000441c0a'), 0::numeric,
  'an older order whose holds were taken again later keeps its place at the front');
select is(pg_temp.short('00000000-0000-4000-8000-000000441c0a'), 0, 'order A is covered');
select is(pg_temp.short('00000000-0000-4000-8000-000000441c0b'), 0, 'order B is covered');
select is((select q.held_before from public.order_hold_queue q
  where q.order_id = '00000000-0000-4000-8000-000000441c0b'), 3::numeric, 'the older order''s 3 units are ahead of order B');

-- A write-off of 2 takes on hand to 3, below the 5 held: the oldest order keeps its units, the newer one is short.
select pg_temp.take('00000000-0000-4000-8000-000000441b01', 2);
select is(pg_temp.short('00000000-0000-4000-8000-000000441c0a'), 0, 'after the write-off the oldest order is still covered');
select is(pg_temp.short('00000000-0000-4000-8000-000000441c0b'), 2, 'after the write-off order B is short 2');
-- One more unit out: order A is short too.
select pg_temp.take('00000000-0000-4000-8000-000000441b01', 2);
select is(pg_temp.short('00000000-0000-4000-8000-000000441c0a'), 2, 'on hand 1 covers 1 of order A''s 3');
select is(pg_temp.short('00000000-0000-4000-8000-000000441c0b'), 2, 'and none of order B''s 2');

-- Cancelling order A releases its holds: order B moves up and on hand 1 covers 1 of its 2.
select null::void from public.set_order_status('00000000-0000-4000-8000-000000441c0a', 'cancelled',
  '00000000-0000-4000-8000-000000441a01');
select is((select count(*)::int from public.order_hold_queue q
  where q.order_id = '00000000-0000-4000-8000-000000441c0a'), 0, 'a released hold leaves the queue');
select is(pg_temp.short('00000000-0000-4000-8000-000000441c0b'), 1, 'order B now gets the unit left');

-- V2 on hand 2: a deposit hold taken before order C competes for the same units, oldest first.
select public.create_reservation('00000000-0000-4000-8000-000000441b02', 1, 'Deposit HQ', '+994500000442', 10, 0,
  'deposit', null, null, '00000000-0000-4000-8000-000000441a01');
set local session_replication_role = replica;
update public.reservations set created_at = now() - interval '3 hours'
where variant_id = '00000000-0000-4000-8000-000000441b02' and hold_type = 'deposit';
set local session_replication_role = origin;
select pg_temp.place('00000000-0000-4000-8000-000000441c0c', '00000000-0000-4000-8000-000000441b02', 1, now() - interval '1 hour');
select pg_temp.take('00000000-0000-4000-8000-000000441b02', 1);
select is(pg_temp.short('00000000-0000-4000-8000-000000441c0c'), 1, 'the older deposit keeps the last unit and order C is short');
select is((select q.order_id from public.order_hold_queue q
  where q.variant_id = '00000000-0000-4000-8000-000000441b02' and q.held_before = 0), null::uuid,
  'the deposit (no order) is first in the queue');

-- V3: an order that is not short has short_units 0, and an order without holds has 0 too.
select pg_temp.place('00000000-0000-4000-8000-000000441c0d', '00000000-0000-4000-8000-000000441b03', 1, now());
select is(pg_temp.short('00000000-0000-4000-8000-000000441c0d'), 0, 'a covered order on another variant is not short');
select is(pg_temp.short('00000000-0000-4000-8000-000000441c0a'), 0, 'a cancelled order has no holds, so it is not short');

-- V4 tracks no stock: an order for it holds nothing in the queue.
select pg_temp.place('00000000-0000-4000-8000-000000441c0e', '00000000-0000-4000-8000-000000441b04', 4, now());
select is((select count(*)::int from public.order_hold_queue q
  where q.variant_id = '00000000-0000-4000-8000-000000441b04'), 0, 'a variant without stock tracking is never in the queue');
select is(pg_temp.short('00000000-0000-4000-8000-000000441c0e'), 0, 'and its order is never short');

select * from finish();
rollback;
