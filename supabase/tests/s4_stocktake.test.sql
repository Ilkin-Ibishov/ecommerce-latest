-- Slice S4 WP3 (docs/archive/tasks/s4-stock-flows.md AC 17-19): a count posts at the time it is posted (no typed date),
-- an edited line is counted again, and zones add up while a same-zone line or a move between counts needs the
-- owner. The full count and the cost check (#321) are in s4_stocktake_full.test.sql.
-- Fixed id prefix 00000000-0000-4000-8000-0000000d3...; times are set on the rows (G-S4-2); every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(36);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000d3a01', 's4-st-owner@example.invalid'),
  ('00000000-0000-4000-8000-0000000d3a02', 's4-st-seller@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000d3a01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000d3a02';
set local session_replication_role = origin;
update public.site_settings set allow_negative_stock = false where store_id = '00000000-0000-4000-8000-000000000001';

-- Tracked variants v1..v9 (price 10, cost 5).
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000d3b00', 'pgtap-s4-stocktake', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-0000000d3b0' || n)::uuid, '00000000-0000-4000-8000-0000000d3b00', 'S4S-V' || n, 10, n = 1, true
from generate_series(1, 9) n;
select public.set_opening_cost(('00000000-0000-4000-8000-0000000d3b0' || n)::uuid, 5, false) from generate_series(1, 9) n;

create function pg_temp.v(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000d3b0' || n)::uuid $$;
create function pg_temp.stock(n int, q numeric) returns void language sql as $$
  select null::void from public.set_variant_stock_safe(pg_temp.v(n), q, '00000000-0000-4000-8000-0000000d3a01') $$;
create function pg_temp.on_hand(n int) returns numeric language sql as $$
  select on_hand from public.product_variants where id = pg_temp.v(n) $$;
create function pg_temp.st(p_id uuid) returns uuid language sql as $$
  insert into public.stocktakes (id, title, created_by) values (p_id, 'S4 count', '00000000-0000-4000-8000-0000000d3a01')
  returning id $$;
create function pg_temp.line(p_st uuid, n int, q numeric, p_zone text default null, p_at timestamptz default null)
returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into public.stocktake_lines (stocktake_id, variant_id, counter_id, counted_quantity, location_note)
  values (p_st, pg_temp.v(n), '00000000-0000-4000-8000-0000000d3a02', q, p_zone) returning id into v_id;
  if p_at is not null then
    update public.stocktake_line_snapshots set captured_at = p_at where line_id = v_id;
  end if;
  return v_id;
end $$;
create function pg_temp.post(p_st uuid) returns void language sql as $$
  select public.post_stocktake(p_st, '00000000-0000-4000-8000-0000000d3a01') $$;
create function pg_temp.delta(p_st uuid, n int) returns numeric language sql as $$
  select sum(quantity_delta) from public.stock_movements
  where reference_type = 'stocktake' and reference_id = p_st::text and variant_id = pg_temp.v(n) $$;
-- A movement at a given time (rows set directly, G-S4-2).
create function pg_temp.moved_at(n int, q numeric, p_at timestamptz) returns void language plpgsql as $$
begin
  perform pg_temp.stock(n, pg_temp.on_hand(n) + q);
  set local session_replication_role = replica;
  update public.stock_movements set created_at = p_at
  where id = (select id from public.stock_movements where variant_id = pg_temp.v(n) order by created_at desc, id limit 1);
  set local session_replication_role = origin;
end $$;

-- Schema of the package.
select has_column('public', 'stocktakes', 'is_full', 'a stocktake is opened as full or partial');
select col_default_is('public', 'stocktakes', 'is_full', 'false', 'existing and new counts are partial unless chosen');
select has_function('public', 'post_stocktake', array['uuid', 'uuid', 'jsonb'],
  'post_stocktake takes the confirmed "0 sayilacaq" list (items and the quantities the owner saw)');
select hasnt_function('public', 'post_stocktake', array['uuid', 'uuid'], 'the two-argument post_stocktake is gone');
select has_function('public', 'stocktake_uncounted', array['uuid'], 'the uncounted list can be read');

-- AC17: nobody types a posting date: a draft insert or update that sets one is refused (ST081).
select throws_ok($$insert into public.stocktakes (title, created_by, posting_date)
    values ('typed', '00000000-0000-4000-8000-0000000d3a01', now() - interval '1 day')$$,
  'ST081', null, 'AC17: a new draft with a posting date is refused');
select pg_temp.st('00000000-0000-4000-8000-0000000d3c11');
select throws_ok($$update public.stocktakes set posting_date = now() - interval '1 day'
    where id = '00000000-0000-4000-8000-0000000d3c11'$$,
  'ST081', null, 'AC17: setting a posting date on a draft is refused');

-- AC17: a draft that already has one (made before S4) posts at the time it is posted.
set local session_replication_role = replica;
insert into public.stocktakes (id, title, created_by, posting_date)
values ('00000000-0000-4000-8000-0000000d3c12', 'old draft', '00000000-0000-4000-8000-0000000d3a01', now() - interval '3 days');
set local session_replication_role = origin;
select lives_ok($$update public.stocktakes set title = 'old draft, renamed' where id = '00000000-0000-4000-8000-0000000d3c12'$$,
  'AC17: an old draft with a date can still be edited');
select pg_temp.stock(1, 5);
select pg_temp.line('00000000-0000-4000-8000-0000000d3c12', 1, 3);
select lives_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d3c12')$$, 'AC17: the old draft posts');
select is((select posting_date from public.stock_movements where reference_id = '00000000-0000-4000-8000-0000000d3c12'),
  now(), 'AC17: its movement carries the time it was posted, not the old date');
select is((select posting_date from public.stocktakes where id = '00000000-0000-4000-8000-0000000d3c12'), now(),
  'AC17: the stocktake records the time it was posted');
select is(pg_temp.on_hand(1), 3::numeric, 'AC17: on hand is the count');

-- AC18: on hand 7, a line counts 5 at t1, the till sells 2 at t2: posting writes -2 and on hand is 3.
select pg_temp.stock(2, 7);
select pg_temp.st('00000000-0000-4000-8000-0000000d3c21');
select pg_temp.line('00000000-0000-4000-8000-0000000d3c21', 2, 5, null, now() - interval '3 hours');
select is((public.post_counter_sale(jsonb_build_object(
    'id', '00000000-0000-4000-8000-0000000d3d21', 'sold_at', now(), 'payment_method', 'cash', 'note', null,
    'displayed_total', 20, 'bundle_discount', 0, 'owner_discount', 0, 'total_amount', 20,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', pg_temp.v(2), 'quantity', 2,
      'charged_unit_price', 10, 'bundle_id', null, 'net_line_total', 20))),
  'h-s4-st-21', '00000000-0000-4000-8000-0000000d3a02'))->>'status', 'posted', 'AC18: the till sells 2 after the count');
select lives_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d3c21')$$, 'AC18: the count posts');
select is(pg_temp.delta('00000000-0000-4000-8000-0000000d3c21', 2), -2::numeric, 'AC18: posting writes -2');
select is(pg_temp.on_hand(2), 3::numeric, 'AC18: on hand is 3');

-- AC18: editing a line's quantity at t3 takes its count time and system quantity again.
select pg_temp.stock(3, 7);
select pg_temp.st('00000000-0000-4000-8000-0000000d3c22');
select pg_temp.line('00000000-0000-4000-8000-0000000d3c22', 3, 5, null, now() - interval '3 hours');
select pg_temp.stock(3, 5);
update public.stocktake_lines set location_note = 'shelf' where stocktake_id = '00000000-0000-4000-8000-0000000d3c22';
select is((select s.captured_at from public.stocktake_line_snapshots s join public.stocktake_lines l on l.id = s.line_id
  where l.stocktake_id = '00000000-0000-4000-8000-0000000d3c22'), now() - interval '3 hours',
  'AC18: changing only the zone keeps the count time');
update public.stocktake_lines set counted_quantity = 4 where stocktake_id = '00000000-0000-4000-8000-0000000d3c22';
select results_eq($$select s.captured_at, s.snapshot_on_hand from public.stocktake_line_snapshots s
    join public.stocktake_lines l on l.id = s.line_id where l.stocktake_id = '00000000-0000-4000-8000-0000000d3c22'$$,
  $$values (now(), 5::numeric(12,3))$$, 'AC18: a new quantity takes the time and the on hand (5) again');
select lives_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d3c22')$$, 'AC18: the edited count posts');
select is(pg_temp.delta('00000000-0000-4000-8000-0000000d3c22', 3), -1::numeric, 'AC18: against the new snapshot: 4 - 5');
select is(pg_temp.on_hand(3), 4::numeric, 'AC18: on hand is the edited count');

-- AC19: two lines of one item in different zones add up with no resolution.
select pg_temp.stock(4, 6);
select pg_temp.st('00000000-0000-4000-8000-0000000d3c31');
select pg_temp.line('00000000-0000-4000-8000-0000000d3c31', 4, 2, 'A');
select pg_temp.line('00000000-0000-4000-8000-0000000d3c31', 4, 3, 'B');
select lives_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d3c31')$$, 'AC19: zones A and B post unresolved');
select is(pg_temp.on_hand(4), 5::numeric, 'AC19: the two zones add up to 5');

-- AC19: two lines in the same zone, or with none, are refused until the owner resolves them.
select pg_temp.stock(5, 6);
select pg_temp.st('00000000-0000-4000-8000-0000000d3c32');
select pg_temp.line('00000000-0000-4000-8000-0000000d3c32', 5, 2, 'A');
select pg_temp.line('00000000-0000-4000-8000-0000000d3c32', 5, 3, 'A');
select throws_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d3c32')$$, 'ST009', null,
  'AC19: two lines in the same zone are refused');
select pg_temp.st('00000000-0000-4000-8000-0000000d3c33');
select pg_temp.line('00000000-0000-4000-8000-0000000d3c33', 5, 2);
select pg_temp.line('00000000-0000-4000-8000-0000000d3c33', 5, 3);
select throws_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d3c33')$$, 'ST009', null,
  'AC19: two lines with no zone are refused');
insert into public.stocktake_resolutions (stocktake_id, variant_id, resolution_type, resolved_quantity,
  resolved_by, resolved_line_count)
values ('00000000-0000-4000-8000-0000000d3c33', pg_temp.v(5), 'sum', 5, '00000000-0000-4000-8000-0000000d3a01', 2);
select lives_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d3c33')$$, 'AC19: once resolved it posts');
select is(pg_temp.on_hand(5), 5::numeric, 'AC19: at the resolved quantity');

-- AC19: an item that moved between its first and last count line is refused the same way until resolved.
select pg_temp.stock(6, 6);
select pg_temp.st('00000000-0000-4000-8000-0000000d3c34');
select pg_temp.line('00000000-0000-4000-8000-0000000d3c34', 6, 2, 'A', now() - interval '2 hours');
select pg_temp.moved_at(6, -1, now() - interval '90 minutes');
select pg_temp.line('00000000-0000-4000-8000-0000000d3c34', 6, 3, 'B', now() - interval '1 hour');
select throws_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d3c34')$$, 'ST009', null,
  'AC19: a sale between the two zones'' counts is refused');
insert into public.stocktake_resolutions (stocktake_id, variant_id, resolution_type, resolved_quantity,
  resolved_by, resolved_line_count)
values ('00000000-0000-4000-8000-0000000d3c34', pg_temp.v(6), 'sum', 4, '00000000-0000-4000-8000-0000000d3a01', 2);
select lives_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d3c34')$$, 'AC19: resolved, it posts');
select is(pg_temp.on_hand(6), 4::numeric, 'AC19: at the resolved quantity, against the last snapshot (5)');

-- AC19: a movement before the first count line is not "between counts".
select pg_temp.stock(7, 6);
select pg_temp.moved_at(7, -1, now() - interval '3 hours');
select pg_temp.st('00000000-0000-4000-8000-0000000d3c35');
select pg_temp.line('00000000-0000-4000-8000-0000000d3c35', 7, 2, 'A', now() - interval '2 hours');
select pg_temp.line('00000000-0000-4000-8000-0000000d3c35', 7, 2, 'B', now() - interval '1 hour');
select lives_ok($$select pg_temp.post('00000000-0000-4000-8000-0000000d3c35')$$,
  'AC19: a move before the first count leaves the zones adding up');
select is(pg_temp.on_hand(7), 4::numeric, 'AC19: on hand 4');

-- Ledger invariant (QA plan) for the file's variants.
select is((select count(*)::int from public.product_variants pv where pv.id::text like '00000000-0000-4000-8000-0000000d3b0%'
    and pv.on_hand <> (select coalesce(sum(sm.quantity_delta), 0) from public.stock_movements sm where sm.variant_id = pv.id)),
  0, 'on hand equals the ledger for every variant of the file');
select is((select count(*)::int from public.stock_movements sm where sm.variant_id::text like '00000000-0000-4000-8000-0000000d3b0%'
    and not exists (select 1 from public.stock_movement_costs smc where smc.movement_id = sm.id)),
  0, 'every movement of the file has its cost row');
select is((select count(*)::int from public.stock_movements sm join public.stock_movement_costs smc on smc.movement_id = sm.id
    where sm.reference_type = 'stocktake' and sm.variant_id::text like '00000000-0000-4000-8000-0000000d3b0%'
      and smc.unit_cost <> 5),
  0, 'every count movement is valued at the average (5)');
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';
select is((select count(*)::int from public.verify_stock_integrity() where variant_id::text like '00000000-0000-4000-8000-0000000d3b0%'),
  0, 'verify_stock_integrity reports nothing for the file''s variants');

select * from finish();
rollback;
