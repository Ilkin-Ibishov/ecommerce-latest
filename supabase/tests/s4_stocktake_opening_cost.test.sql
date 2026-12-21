-- S4 audit fixes, findings 1 and 4 (docs/archive/audits/claude-s4-stock-flows-audit-counts-cost-proof.md; rules §2 opening
-- cost, §3; #321): an opening count's opening cost 0 counts only with the "pulsuz" tick (ST061 otherwise, as
-- set_opening_cost); a cost row of 0 without the tick is no cost, for the count's pre-check and for the cost engine;
-- an opening count never rewrites the cost of an item that already has one (its opening cost row is not used).
-- Own store; fixed id prefix 00000000-0000-4000-8000-0000000d5...; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000d5e00', 'pgtap-s4-opening-cost');
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000000d5ea1', 's4-oc-owner@example.invalid', '{"store_id":"00000000-0000-4000-8000-0000000d5e00"}'),
  ('00000000-0000-4000-8000-0000000d5ea2', 's4-oc-seller@example.invalid', '{"store_id":"00000000-0000-4000-8000-0000000d5e00"}');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000d5ea1';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000d5ea2';
set local session_replication_role = origin;

set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-0000000d5e00"}';
-- Tracked v1..v4. v1 has no cost; v2 has a cost row of 0 without the tick (a row from before S3, or from this bug);
-- v3 has opening cost 5 and 2 units bought at 5; v4 has no cost.
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000d5f00', 'pgtap-s4-oc', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-0000000d5f0' || n)::uuid, '00000000-0000-4000-8000-0000000d5f00', 'S4OC-V' || n, 10, n = 1, true
from generate_series(1, 4) n;
select set_config('inventory.cost_write', 'on', true);
insert into public.variant_costs (variant_id, store_id, opening_cost, cost_price, avg_cost)
values ('00000000-0000-4000-8000-0000000d5f02', '00000000-0000-4000-8000-0000000d5e00', 0, 0, 0);
select set_config('inventory.cost_write', 'off', true);
select public.set_opening_cost('00000000-0000-4000-8000-0000000d5f03', 5, false);

create function pg_temp.v(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000000d5f0' || n)::uuid $$;
create function pg_temp.on_hand(n int) returns numeric language sql as $$
  select on_hand from public.product_variants where id = pg_temp.v(n) $$;
create function pg_temp.st(p_id uuid, p_opening boolean) returns uuid language sql as $$
  insert into public.stocktakes (id, title, created_by, is_opening_count)
  values (p_id, 'S4 opening cost', '00000000-0000-4000-8000-0000000d5ea1', p_opening) returning id $$;
create function pg_temp.line(p_st uuid, n int, q numeric) returns void language sql as $$
  insert into public.stocktake_lines (stocktake_id, variant_id, counter_id, counted_quantity)
  values (p_st, pg_temp.v(n), '00000000-0000-4000-8000-0000000d5ea2', q) $$;
create function pg_temp.post(p_st uuid) returns void language sql as $$
  select public.post_stocktake(p_st, '00000000-0000-4000-8000-0000000d5ea1') $$;
create function pg_temp.detail(p_sql text) returns jsonb language plpgsql as $$
declare v text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v = pg_exception_detail;
  return nullif(v, '')::jsonb;
end $$;
create function pg_temp.cost(n int) returns text language sql as $$
  select concat_ws('/', opening_cost, avg_cost, cost_is_free) from public.variant_costs where variant_id = pg_temp.v(n) $$;

select null::void from public.set_variant_stock_safe(pg_temp.v(3), 2, '00000000-0000-4000-8000-0000000d5ea1');

-- Finding 1: a cost row of 0 without the tick is no cost. The cost engine refuses an opening balance in ...
select throws_ok($$insert into public.stock_movements (variant_id, quantity_delta, reason, reference_type, actor_id)
    values (pg_temp.v(2), 2, 'opening_balance', 'manual', '00000000-0000-4000-8000-0000000d5ea1')$$, 'ST060', null,
  'F1: the engine refuses an opening balance at opening cost 0 without the tick');
-- ... and a count up is refused by the pre-check, naming the item.
select pg_temp.st('00000000-0000-4000-8000-0000000d5c02', false);
select pg_temp.line('00000000-0000-4000-8000-0000000d5c02', 2, 2);
select throws_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d5c02')$$, 'ST060', null,
  'F1: a count up of an item whose cost row is 0 without the tick is refused');
select is((select array_agg(e->>'sku') from jsonb_array_elements(pg_temp.detail(
    $q$select pg_temp.post('00000000-0000-4000-8000-0000000d5c02')$q$)) e), array['S4OC-V2'],
  'F1: the pre-check names the item');
delete from public.stocktakes where id = '00000000-0000-4000-8000-0000000d5c02';

-- The store's opening count (one per store): v1 opening cost 0, v2 4, v3 3 (v3 has opening cost 5), v4 2.
select pg_temp.st('00000000-0000-4000-8000-0000000d5c01', true);
select pg_temp.line('00000000-0000-4000-8000-0000000d5c01', n, q) from (values (1, 5), (2, 3), (3, 5), (4, 1)) x(n, q);
insert into public.stocktake_opening_costs (stocktake_id, variant_id, opening_unit_cost)
select '00000000-0000-4000-8000-0000000d5c01', pg_temp.v(n), c from (values (1, 0), (2, 4), (3, 3), (4, 2)) x(n, c);

-- Finding 1: an opening cost of 0 without the tick is refused (ST061, the item named), nothing written.
select throws_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d5c01')$$, 'ST061', null,
  'F1: opening cost 0 without the free tick is refused');
select is((select array_agg(e->>'sku') from jsonb_array_elements(pg_temp.detail(
    $q$select pg_temp.post('00000000-0000-4000-8000-0000000d5c01')$q$)) e), array['S4OC-V1'],
  'F1: the refusal names only that item');
select is((select status from public.stocktakes where id = '00000000-0000-4000-8000-0000000d5c01')
    || pg_temp.on_hand(1) || coalesce(pg_temp.cost(1), 'none'), 'draft0.000none', 'F1: nothing is written');

-- With the tick, 0 is the item's cost.
update public.stocktake_opening_costs set cost_is_free = true
where stocktake_id = '00000000-0000-4000-8000-0000000d5c01' and variant_id = pg_temp.v(1);
select lives_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d5c01')$$, 'F1: with the free tick it posts');
select is(pg_temp.cost(1), '0.00/0.0000/t', 'F1: the item is free at opening cost 0');
select is((select smc.unit_cost from public.stock_movements sm join public.stock_movement_costs smc on smc.movement_id = sm.id
    where sm.variant_id = pg_temp.v(1)), 0::numeric(12,4), 'F1: +5 at cost 0');

-- Finding 4: the opening cost applies only to an item with no cost.
select is(pg_temp.cost(3), '5.00/5.0000/f', 'F4: an item with a cost keeps its opening cost and average');
select is((select smc.unit_cost from public.stock_movements sm join public.stock_movement_costs smc on smc.movement_id = sm.id
    where sm.variant_id = pg_temp.v(3) and sm.reference_id = '00000000-0000-4000-8000-0000000d5c01'), 5::numeric(12,4),
  'F4: its +3 comes in at its own average 5, not the typed 3');
select is((select sum(smc.total_cost) from public.stock_movement_costs smc where smc.variant_id = pg_temp.v(3)), 25::numeric,
  'F4: 5 units worth 25, none revalued');
select is(pg_temp.cost(2), '4.00/4.0000/f', 'F1/F4: a cost row of 0 without the tick takes the count''s cost');
select is(pg_temp.cost(4), '2.00/2.0000/f', 'F4: an item with no cost takes the count''s cost');
select is((select count(*)::int from public.product_variants pv where pv.id::text like '00000000-0000-4000-8000-0000000d5f0%'
    and pv.on_hand <> (select coalesce(sum(sm.quantity_delta), 0) from public.stock_movements sm where sm.variant_id = pv.id)),
  0, 'on hand equals the ledger for every variant of the file');

select * from finish();
rollback;
