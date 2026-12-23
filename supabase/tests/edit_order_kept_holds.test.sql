-- #488: an order edit keeps the units the order already holds, even when a write-off has taken on hand below the
-- holds; only units it adds need available stock. Ids use the prefix 00000000-0000-4000-8000-000000488. Every row is
-- rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000488a01', 'k488-seller@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id)
where id = '00000000-0000-4000-8000-000000488a01';
set local session_replication_role = origin;
update public.site_settings set allow_negative_stock = false where store_id = '00000000-0000-4000-8000-000000000001';

-- V1 on hand 6, V2 on hand 5. Order A (older) holds 3 x V1 and 1 x V2, order B (newer) holds 3 x V1. A write-off of 2
-- then takes V1 to 4: A is covered, B is short 2 (issue example).
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000488b00', 'pgtap-k488', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-000000488b0' || n)::uuid, '00000000-0000-4000-8000-000000488b00', 'K488-V' || n, 10, n = 1, true
from generate_series(1, 2) n;
select public.set_opening_cost(pv.id, 1) from public.product_variants pv where pv.product_id = '00000000-0000-4000-8000-000000488b00';
insert into public.stock_movements (variant_id, quantity_delta, reason) values
  ('00000000-0000-4000-8000-000000488b01', 6, 'manual_adjustment'),
  ('00000000-0000-4000-8000-000000488b02', 5, 'manual_adjustment');

create function pg_temp.item(p_v text, p_qty int) returns jsonb language sql as $$
  select jsonb_build_object('product_id', '00000000-0000-4000-8000-000000488b00',
    'variant_id', '00000000-0000-4000-8000-000000488b0' || p_v, 'quantity', p_qty, 'product_price_snapshot', 10,
    'product_title_snapshot', 'K488', 'line_total', p_qty * 10) $$;
create function pg_temp.place(p_order text, p_items jsonb, p_subtotal numeric) returns uuid language sql as $$
  select public.place_manual_order(('00000000-0000-4000-8000-000000488c0' || p_order)::uuid,
    '00000000-0000-4000-8000-000000488a01', 'whatsapp', 'K488 buyer', '+994500000488', 'Baku', p_subtotal, p_items) $$;
create function pg_temp.line(p_order text, p_v text) returns uuid language sql as $$
  select id from public.order_items where order_id = ('00000000-0000-4000-8000-000000488c0' || p_order)::uuid
    and variant_id = ('00000000-0000-4000-8000-000000488b0' || p_v)::uuid $$;
create function pg_temp.kept(p_order text, p_v text, p_qty int) returns jsonb language sql as $$
  select jsonb_build_object('item_id', pg_temp.line(p_order, p_v), 'quantity', p_qty) $$;
create function pg_temp.edit(p_order text, p_items jsonb, p_subtotal numeric) returns jsonb language sql as $$
  select public.edit_order(('00000000-0000-4000-8000-000000488c0' || p_order)::uuid,
    '00000000-0000-4000-8000-000000488a01', null, p_items, p_subtotal, 0, false, null) $$;
create function pg_temp.held(p_order text, p_v text) returns numeric language sql as $$
  select coalesce(sum(r.quantity), 0) from public.reservations r
  join public.order_items oi on oi.id = r.order_item_id
  where oi.order_id = ('00000000-0000-4000-8000-000000488c0' || p_order)::uuid and r.status = 'active'
    and r.variant_id = ('00000000-0000-4000-8000-000000488b0' || p_v)::uuid $$;

select pg_temp.place('a', jsonb_build_array(pg_temp.item('1', 3), pg_temp.item('2', 1)), 40);
select pg_temp.place('b', jsonb_build_array(pg_temp.item('1', 3)), 30);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000000488b01', -2, 'manual_adjustment');
select is((select on_hand from public.product_variants where id = '00000000-0000-4000-8000-000000488b01'), 4::numeric,
  'setup: V1 on hand 4 under holds of 6');

-- The issue: editing another line of the older order keeps its 3 x V1.
select lives_ok($$select pg_temp.edit('a', jsonb_build_array(pg_temp.kept('a', '1', 3), pg_temp.kept('a', '2', 2)), 50)$$,
  'an edit of another line is not refused for units the order already holds');
select is(array[pg_temp.held('a', '1'), pg_temp.held('a', '2')], array[3, 2]::numeric[], 'the order keeps 3 x V1 and holds 2 x V2');

-- The short, newer order may be edited too; it keeps what it held and stays short.
select lives_ok($$select pg_temp.edit('b', jsonb_build_array(pg_temp.kept('b', '1', 3), pg_temp.item('2', 1)), 40)$$,
  'the short order may change another line');
select is(pg_temp.held('b', '1'), 3::numeric, 'the short order keeps its 3 x V1');

-- Fewer units are always allowed; a line swapped for a new line of the same variant keeps the units too.
select lives_ok($$select pg_temp.edit('a', jsonb_build_array(pg_temp.kept('a', '1', 2), pg_temp.kept('a', '2', 2)), 40)$$,
  'a lower quantity is allowed');
select lives_ok($$select pg_temp.edit('a', jsonb_build_array(pg_temp.item('1', 2), pg_temp.kept('a', '2', 2)), 40)$$,
  'a line replaced by a new line of the same variant keeps the units');
select is(pg_temp.held('a', '1'), 2::numeric, 'the new line holds the 2 units');

-- Added units still need available stock: A now holds 2 and B 3 of V1, so nothing is free.
select throws_ok($$select pg_temp.edit('a', jsonb_build_array(pg_temp.kept('a', '1', 3), pg_temp.kept('a', '2', 2)), 50)$$,
  'ST014', null, 'more units than the order held are refused when nothing is free');
select is(pg_temp.held('a', '1'), 2::numeric, 'the refused edit changes nothing');

-- Free stock covers added units: 2 more V1 make 1 free, enough for one unit more.
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000000488b01', 2, 'manual_adjustment');
select lives_ok($$select pg_temp.edit('a', jsonb_build_array(pg_temp.kept('a', '1', 3), pg_temp.kept('a', '2', 2)), 50)$$,
  'one more unit is allowed when one is free');

-- Placing an order still always needs available stock.
select throws_ok($$select pg_temp.place('c', jsonb_build_array(pg_temp.item('1', 1)), 10)$$,
  'ST014', null, 'a new order is still refused when nothing is free');

select * from finish();
rollback;
