-- S4 audit fixes, findings 2 and 6 (docs/archive/audits/claude-s4-stock-flows-audit-counts-cost-proof.md; rules §3; AC 19-20):
-- a full count's "0 sayilacaq" confirm covers the quantities the owner saw, so a listed item that moved after the
-- tick is refused (ST082, the new list with quantities); zones are compared after trimming, collapsing spaces and
-- Azerbaijani lower case, so the same shelf typed two ways is one zone.
-- Own store (a full count lists the whole store); fixed id prefix 00000000-0000-4000-8000-0000000d6...; rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000d6e00', 'pgtap-s4-confirm-zones');
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000000d6ea1', 's4-cz-owner@example.invalid', '{"store_id":"00000000-0000-4000-8000-0000000d6e00"}'),
  ('00000000-0000-4000-8000-0000000d6ea2', 's4-cz-seller@example.invalid', '{"store_id":"00000000-0000-4000-8000-0000000d6e00"}');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000d6ea1';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000d6ea2';
set local session_replication_role = origin;

set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-0000000d6e00"}';
-- Tracked v1..v6, cost 5.
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000d6f00', 'pgtap-s4-cz', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-0000000d6f0' || n)::uuid, '00000000-0000-4000-8000-0000000d6f00', 'S4CZ-V' || n, 10, n = 1, true
from generate_series(1, 6) n;
select public.set_opening_cost(('00000000-0000-4000-8000-0000000d6f0' || n)::uuid, 5, false) from generate_series(1, 6) n;

create function pg_temp.v(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000000d6f0' || n)::uuid $$;
create function pg_temp.stock(n int, q numeric) returns void language sql as $$
  select null::void from public.set_variant_stock_safe(pg_temp.v(n), q, '00000000-0000-4000-8000-0000000d6ea1') $$;
create function pg_temp.on_hand(n int) returns numeric language sql as $$
  select on_hand from public.product_variants where id = pg_temp.v(n) $$;
create function pg_temp.st(p_id uuid, p_full boolean) returns uuid language sql as $$
  insert into public.stocktakes (id, title, created_by, is_full)
  values (p_id, 'S4 confirm', '00000000-0000-4000-8000-0000000d6ea1', p_full) returning id $$;
create function pg_temp.line(p_st uuid, n int, q numeric, p_zone text default null) returns void language sql as $$
  insert into public.stocktake_lines (stocktake_id, variant_id, counter_id, counted_quantity, location_note)
  values (p_st, pg_temp.v(n), '00000000-0000-4000-8000-0000000d6ea2', q, p_zone) $$;
-- The confirm the owner sends: the items and the quantities the list showed.
create function pg_temp.post(p_st uuid, p_seen jsonb default null) returns void language sql as $$
  select public.post_stocktake(p_st, '00000000-0000-4000-8000-0000000d6ea1', p_seen) $$;
create function pg_temp.seen(variadic p int[]) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('variant_id', pg_temp.v(p[i]), 'on_hand', p[i + 1]))
  from generate_series(1, array_length(p, 1), 2) i $$;
create function pg_temp.detail(p_sql text) returns jsonb language plpgsql as $$
declare v text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v = pg_exception_detail;
  return nullif(v, '')::jsonb;
end $$;

select has_function('public', 'post_stocktake', array['uuid', 'uuid', 'jsonb'],
  'F2: post_stocktake takes the confirmed list with quantities');
select hasnt_function('public', 'post_stocktake', array['uuid', 'uuid', 'uuid[]'], 'F2: a confirm of ids alone is gone');

-- Finding 2: the owner sees v2: 3 and v3: 5, and ticks. Then 10 of v2 are received and one v3 is sold.
select pg_temp.stock(1, 4);
select pg_temp.stock(2, 3);
select pg_temp.stock(3, 5);
select pg_temp.st('00000000-0000-4000-8000-0000000d6c01', true);
select pg_temp.line('00000000-0000-4000-8000-0000000d6c01', 1, 4);
select is(pg_temp.detail($$select pg_temp.post('00000000-0000-4000-8000-0000000d6c01')$$) @> pg_temp.seen(2, 3, 3, 5), true,
  'F2: the list shows v2: 3 and v3: 5');
select pg_temp.stock(2, 13);
select throws_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d6c01', pg_temp.seen(2, 3, 3, 5))$$, 'ST082', null,
  'F2: a listed item that received units after the tick is refused');
select is((select jsonb_agg(jsonb_build_object('variant_id', e->'variant_id', 'on_hand', (e->>'on_hand')::numeric))
    from jsonb_array_elements(pg_temp.detail(
      $q$select pg_temp.post('00000000-0000-4000-8000-0000000d6c01', pg_temp.seen(2, 3, 3, 5))$q$)) e),
  pg_temp.seen(2, 13, 3, 5), 'F2: the refusal brings the new list with quantities');
select is(pg_temp.on_hand(2) || '/' || (select status from public.stocktakes where id = '00000000-0000-4000-8000-0000000d6c01'),
  '13.000/draft', 'F2: nothing is written');
select pg_temp.stock(3, 4);
select throws_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d6c01', pg_temp.seen(2, 13, 3, 5))$$, 'ST082', null,
  'F2: a listed item that sold a unit after the tick is refused');
select throws_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d6c01',
    jsonb_build_array(jsonb_build_object('variant_id', pg_temp.v(2)), jsonb_build_object('variant_id', pg_temp.v(3))))$$,
  'ST082', null, 'F2: a confirm with no quantities is refused');
select lives_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d6c01', pg_temp.seen(3, 4, 2, 13))$$,
  'F2: the confirm of the new list posts');
select results_eq($$select variant_id, quantity_delta from public.stock_movements
    where reference_type = 'stocktake' and reference_id = '00000000-0000-4000-8000-0000000d6c01' order by variant_id$$,
  $$values (pg_temp.v(2), -13::numeric(12,3)), (pg_temp.v(3), -4::numeric(12,3))$$,
  'F2: each item goes to 0 by the quantity the owner confirmed');

-- Finding 6: the same shelf typed two ways is one zone, so the two lines need the owner.
select pg_temp.stock(4, 5);
select pg_temp.st('00000000-0000-4000-8000-0000000d6c02', false);
select pg_temp.line('00000000-0000-4000-8000-0000000d6c02', 4, 5, 'Rəf 1');
select pg_temp.line('00000000-0000-4000-8000-0000000d6c02', 4, 5, E' rəf \t 1 ');
select throws_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d6c02')$$, 'ST009', null,
  'F6: "Rəf 1" and " rəf  1 " are one zone');
select is(public.stocktake_zone_key('IŞIQ İÇİ'), public.stocktake_zone_key('ışıq içi'),
  'F6: Azerbaijani case: I is ı and İ is i');
select isnt(public.stocktake_zone_key('Rəf 1'), public.stocktake_zone_key('Rəf 2'), 'F6: different shelves stay different');
select is(public.stocktake_zone_key(E'   '), null, 'F6: a blank zone is no zone');
delete from public.stocktakes where id = '00000000-0000-4000-8000-0000000d6c02';
select pg_temp.st('00000000-0000-4000-8000-0000000d6c03', false);
select pg_temp.line('00000000-0000-4000-8000-0000000d6c03', 4, 2, 'IŞIQ');
select pg_temp.line('00000000-0000-4000-8000-0000000d6c03', 4, 3, 'Rəf 2');
select lives_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d6c03')$$, 'F6: two different zones still add up');
select is(pg_temp.on_hand(4), 5::numeric, 'F6: 2 + 3 counted over a snapshot of 5');
select is((select count(*)::int from public.product_variants pv where pv.id::text like '00000000-0000-4000-8000-0000000d6f0%'
    and pv.on_hand <> (select coalesce(sum(sm.quantity_delta), 0) from public.stock_movements sm where sm.variant_id = pv.id)),
  0, 'on hand equals the ledger for every variant of the file');

select * from finish();
rollback;
