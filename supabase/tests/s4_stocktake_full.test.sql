-- Slice S4 WP3 (docs/archive/tasks/s4-stock-flows.md AC 20; rules §3 count rules and opening cost; #321): a full count
-- lists every tracked item nobody counted as "0 sayilacaq" and posts only with the owner's confirm of exactly that
-- list (G-S4-7); a partial count leaves them. A count that adds units to an item with no cost is refused (ST060).
-- Runs in its own store so the store's whole uncounted list is the file's own. Prefix 00000000-0000-4000-8000-0000000d3f.
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000d3e00', 'pgtap-s4-stocktake-full');
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000000d3ea1', 's4-stf-owner@example.invalid', '{"store_id":"00000000-0000-4000-8000-0000000d3e00"}'),
  ('00000000-0000-4000-8000-0000000d3ea2', 's4-stf-seller@example.invalid', '{"store_id":"00000000-0000-4000-8000-0000000d3e00"}');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000d3ea1';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000d3ea2';
set local session_replication_role = origin;

-- Everything below is written as the API writes it: store_api in store B.
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-0000000d3e00"}';
-- Tracked v1..v6 (cost 5), a service v7, v8 and v9 with no cost, va free with the tick.
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000d3f00', 'pgtap-s4-stf', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-0000000d3f0' || n)::uuid, '00000000-0000-4000-8000-0000000d3f00', 'S4F-V' || n, 10,
       n = '1', n <> '7'
from unnest(array['1', '2', '3', '4', '5', '6', '7', '8', '9', 'a']) n;
select public.set_opening_cost(('00000000-0000-4000-8000-0000000d3f0' || n)::uuid, 5, false) from generate_series(1, 6) n;
select public.set_opening_cost('00000000-0000-4000-8000-0000000d3f0a', 0, true);

create function pg_temp.v(n text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000000d3f0' || n)::uuid $$;
create function pg_temp.stock(n text, q numeric) returns void language sql as $$
  select null::void from public.set_variant_stock_safe(pg_temp.v(n), q, '00000000-0000-4000-8000-0000000d3ea1') $$;
create function pg_temp.on_hand(n text) returns numeric language sql as $$
  select on_hand from public.product_variants where id = pg_temp.v(n) $$;
create function pg_temp.st(p_id uuid, p_full boolean, p_opening boolean default false) returns uuid language sql as $$
  insert into public.stocktakes (id, title, created_by, is_full, is_opening_count)
  values (p_id, 'S4 full', '00000000-0000-4000-8000-0000000d3ea1', p_full, p_opening) returning id $$;
create function pg_temp.line(p_st uuid, n text, q numeric) returns void language sql as $$
  insert into public.stocktake_lines (stocktake_id, variant_id, counter_id, counted_quantity)
  values (p_st, pg_temp.v(n), '00000000-0000-4000-8000-0000000d3ea2', q) $$;
-- The owner confirms the listed items with the quantities the list shows now (audit finding 2: the confirm holds
-- what the owner saw; s4_stocktake_confirm_zones.test.sql covers a list that moved after the tick).
create function pg_temp.post(p_st uuid, p_confirmed text[] default null) returns void language sql as $$
  select public.post_stocktake(p_st, '00000000-0000-4000-8000-0000000d3ea1',
    (select jsonb_agg(jsonb_build_object('variant_id', pg_temp.v(c), 'on_hand', pg_temp.on_hand(c))) from unnest(p_confirmed) c)) $$;
create function pg_temp.detail(p_sql text) returns jsonb language plpgsql as $$
declare v text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v = pg_exception_detail;
  return v::jsonb;
end $$;

select pg_temp.stock('1', 4);
select pg_temp.stock('2', 3);
select pg_temp.stock('4', 2);

-- AC20: a full count lists every tracked item with on hand other than 0 and no line.
select pg_temp.st('00000000-0000-4000-8000-0000000d3c41', true);
select pg_temp.line('00000000-0000-4000-8000-0000000d3c41', '1', 4);
select results_eq($$select variant_id, sku, on_hand from public.stocktake_uncounted('00000000-0000-4000-8000-0000000d3c41')
    order by sku$$,
  $$values (pg_temp.v('2'), 'S4F-V2'::text, 3::numeric(12,3)), (pg_temp.v('4'), 'S4F-V4'::text, 2::numeric(12,3))$$,
  'AC20: the list holds v2 and v4 (v1 was counted, v3 has none, v7 tracks no stock)');

-- AC20: posting without the owner's confirm of exactly that list is refused (ST082, the list in DETAIL).
select throws_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d3c41')$$, 'ST082', null,
  'AC20: posting with no confirm is refused');
select is((select array_agg(e->>'variant_id' order by e->>'sku')
    from jsonb_array_elements(pg_temp.detail($q$select pg_temp.post('00000000-0000-4000-8000-0000000d3c41')$q$)) e),
  array[pg_temp.v('2')::text, pg_temp.v('4')::text], 'AC20: the refusal names the list');
select throws_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d3c41', array['2'])$$, 'ST082', null,
  'AC20: a confirm missing an item is refused');
select throws_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d3c41', array['2', '4', '3'])$$, 'ST082', null,
  'AC20: a confirm with an extra item is refused');

-- G-S4-7: the confirm must match the list as it is at posting.
select pg_temp.stock('3', 1);
select throws_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d3c41', array['2', '4'])$$, 'ST082', null,
  'AC20: once v3 has stock, the old confirm is refused');
select lives_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d3c41', array['4', '3', '2'])$$,
  'AC20: the confirm of the list as it is now posts');
select is(array[pg_temp.on_hand('2'), pg_temp.on_hand('3'), pg_temp.on_hand('4')], array[0, 0, 0]::numeric[],
  'AC20: each listed item goes to 0');
select results_eq($$select variant_id, quantity_delta, reason::text from public.stock_movements
    where reference_type = 'stocktake' and reference_id = '00000000-0000-4000-8000-0000000d3c41' order by variant_id$$,
  $$values (pg_temp.v('2'), -3::numeric(12,3), 'stocktake_correction'::text),
           (pg_temp.v('3'), -1::numeric(12,3), 'stocktake_correction'::text),
           (pg_temp.v('4'), -2::numeric(12,3), 'stocktake_correction'::text)$$,
  'AC20: by one stocktake_correction of -on hand each, and none for the counted v1');
select is(pg_temp.on_hand('1'), 4::numeric, 'AC20: the counted item keeps its count');

-- AC20: a partial count has no list and leaves uncounted items as they are.
select pg_temp.stock('2', 3);
select pg_temp.st('00000000-0000-4000-8000-0000000d3c42', false);
select pg_temp.line('00000000-0000-4000-8000-0000000d3c42', '6', 2);
select is((select count(*)::int from public.stocktake_uncounted('00000000-0000-4000-8000-0000000d3c42')), 0,
  'AC20: a partial count lists nothing');
select lives_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d3c42')$$, 'AC20: a partial count posts with no confirm');
select is(array[pg_temp.on_hand('1'), pg_temp.on_hand('2'), pg_temp.on_hand('6')], array[4, 3, 2]::numeric[],
  'AC20: v1 and v2 are unchanged; v6 takes its count');
select is((select smc.unit_cost from public.stock_movements sm join public.stock_movement_costs smc on smc.movement_id = sm.id
    where sm.reference_id = '00000000-0000-4000-8000-0000000d3c42'), 5::numeric(12,4), 'a count up comes in at the average');

-- #321: a count that adds units to an item with no cost is refused, naming the items, and writes nothing.
select pg_temp.st('00000000-0000-4000-8000-0000000d3c51', false);
select pg_temp.line('00000000-0000-4000-8000-0000000d3c51', '8', 2);
select throws_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d3c51')$$, 'ST060', null,
  '#321: counting up an item with no cost is refused');
select is((select array_agg(e->>'sku') from jsonb_array_elements(pg_temp.detail(
    $q$select pg_temp.post('00000000-0000-4000-8000-0000000d3c51')$q$)) e), array['S4F-V8'],
  '#321: the refusal names the item');
select is((select status from public.stocktakes where id = '00000000-0000-4000-8000-0000000d3c51')
    || (select count(*) from public.stock_movements where variant_id = pg_temp.v('8')), 'draft0',
  '#321: the count stays a draft and no movement is written');
select pg_temp.st('00000000-0000-4000-8000-0000000d3c52', false);
select pg_temp.line('00000000-0000-4000-8000-0000000d3c52', 'a', 2);
select lives_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d3c52')$$, '#321: an item free with the tick counts up');

-- #321: an opening count takes its own opening cost; without one the item is refused the same way.
select pg_temp.st('00000000-0000-4000-8000-0000000d3c53', false, true);
select pg_temp.line('00000000-0000-4000-8000-0000000d3c53', '9', 3);
select throws_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d3c53')$$, 'ST060', null,
  '#321: an opening count with no opening cost for the item is refused');
insert into public.stocktake_opening_costs (stocktake_id, variant_id, opening_unit_cost)
values ('00000000-0000-4000-8000-0000000d3c53', pg_temp.v('9'), 4);
select lives_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d3c53')$$, '#321: with its opening cost it posts');
select results_eq($$select sm.reason::text, sm.quantity_delta, smc.unit_cost from public.stock_movements sm
    join public.stock_movement_costs smc on smc.movement_id = sm.id where sm.variant_id = pg_temp.v('9')$$,
  $$values ('opening_balance'::text, 3::numeric(12,3), 4::numeric(12,4))$$, '#321: +3 opening balance at the entered cost 4');
select is((select opening_cost from public.variant_costs where variant_id = pg_temp.v('9')), 4::numeric(10,2),
  '#321: the item now has its opening cost');

-- Ledger invariant (QA plan) for the file's variants.
select is((select count(*)::int from public.product_variants pv where pv.id::text like '00000000-0000-4000-8000-0000000d3f0%'
    and pv.on_hand <> (select coalesce(sum(sm.quantity_delta), 0) from public.stock_movements sm where sm.variant_id = pv.id)),
  0, 'on hand equals the ledger for every variant of the file');
select is((select count(*)::int from public.stock_movements sm where sm.variant_id::text like '00000000-0000-4000-8000-0000000d3f0%'
    and not exists (select 1 from public.stock_movement_costs smc where smc.movement_id = sm.id)),
  0, 'every movement of the file has its cost row');
select is((select count(*)::int from public.stock_movement_costs smc where smc.variant_id::text like '00000000-0000-4000-8000-0000000d3f0%'
    and smc.quantity_delta > 0 and smc.unit_cost = 0 and smc.variant_id <> pg_temp.v('a')),
  0, 'no unit came in at cost 0 without the free tick');
select is((select count(*)::int from public.verify_stock_integrity() where variant_id::text like '00000000-0000-4000-8000-0000000d3f0%'),
  0, 'verify_stock_integrity reports nothing for the file''s variants');

-- Tenant isolation: another store cannot read this store's list.
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';
select throws_ok($$select * from public.stocktake_uncounted('00000000-0000-4000-8000-0000000d3c41')$$, '42501', null,
  'another store''s request cannot read the uncounted list');
select throws_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d3c52')$$, '42501', null,
  'nor post this store''s count');

select * from finish();
rollback;
