-- Goods receipt entry: a product entered again at the same cost grows its line (rules §3), and the two cost reads.
-- Runs as store_api with the first store's claims, as the API does. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(36);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000e1a01', 'rle-owner@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000e1a01';
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000e1b00', 'pgtap-rle', 42);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-0000000e1b0' || n)::uuid, '00000000-0000-4000-8000-0000000e1b00', 'RLE-V' || n, 42, n = 1, true
from generate_series(1, 2) n;
insert into public.goods_receipts (id, receipt_number, status, created_by)
select ('00000000-0000-4000-8000-0000000e1d0' || n)::uuid, 'GR-RLE-0' || n, 'draft', '00000000-0000-4000-8000-0000000e1a01'
from generate_series(1, 5) n;
insert into public.goods_receipt_costs (receipt_id, additional_costs) values ('00000000-0000-4000-8000-0000000e1d02', 10);

create function pg_temp.v(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000000e1b0' || n)::uuid $$;
create function pg_temp.r(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000000e1d0' || n)::uuid $$;
-- Entry e (0: no id) of q units of variant n on receipt g.
create function pg_temp.enter(g int, n int, q int, cost numeric, e int, sees boolean default true) returns jsonb language sql as $$
  select public.add_goods_receipt_line(pg_temp.r(g), pg_temp.v(n), q, cost, e,
    case when e > 0 then ('00000000-0000-4000-8000-0000000e1e' || lpad(e::text, 2, '0'))::uuid end, sees) $$;
-- The lines of receipt g as "quantity@cost", in their order.
create function pg_temp.lines(g int) returns text language sql as $$
  select string_agg(l.quantity::int || '@' || coalesce(c.unit_cost::text, '-'), ' ' order by l.sort_order, l.created_at, l.quantity)
  from public.goods_receipt_lines l left join public.goods_receipt_line_costs c on c.line_id = l.id
  where l.receipt_id = pg_temp.r(g) $$;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlstate;
end $$;

select ok(not has_function_privilege(r, f, 'execute'), r || ' cannot call ' || split_part(f, '(', 1))
from unnest(array['anon', 'authenticated']) r, unnest(array[
  'public.add_goods_receipt_line(uuid,uuid,integer,numeric,integer,uuid,boolean)',
  'public.last_purchase_costs(uuid[])', 'public.receipt_landed_costs(uuid)']) f;

select set_config('request.jwt.claims', '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}', true);
set local role store_api;

-- Joining, receipt 1.
select is(pg_temp.enter(1, 1, 1, null, 1) -> 'previous_quantity', 'null'::jsonb, 'a first entry makes a line');
select is((pg_temp.enter(1, 1, 1, null, 2) ->> 'previous_quantity')::numeric, 1::numeric, 'a scan with no cost joins the line with no cost');
select is(pg_temp.lines(1), '2@-', 'the line has 2 units, still with no cost');
select is(pg_temp.enter(1, 1, 1, null, 2) ->> 'repeated', 'true', 'the same entry again is a repeat');
select is(pg_temp.lines(1), '2@-', 'a repeat changes nothing');
select is(pg_temp.enter(1, 1, 1, 15.5, 3) -> 'previous_quantity', 'null'::jsonb, 'a cost does not join a line with no cost');
select is((pg_temp.enter(1, 1, 2, 15.50, 4) ->> 'quantity')::numeric, 3::numeric, 'the same cost joins');
select is((pg_temp.enter(1, 1, 1, 15.504, 5) ->> 'quantity')::numeric, 4::numeric, 'costs are compared as they are stored, at 2 decimals');
select is(pg_temp.enter(1, 1, 1, 16, 6) -> 'previous_quantity', 'null'::jsonb, 'another cost makes a line');
select is(pg_temp.lines(1), '2@- 4@15.50 1@16.00', 'three lines, in the order they were entered');
select is(pg_temp.enter(1, 1, 1, 15.50, 7, false) -> 'previous_quantity', 'null'::jsonb, 'without money.view the same cost does not join');
select is((pg_temp.enter(1, 1, 1, null, 8, false) ->> 'quantity')::numeric, 3::numeric, 'without money.view a scan with no cost joins the line with no cost');
select is(pg_temp.enter(1, 1, 999999, null, 9) -> 'previous_quantity', 'null'::jsonb, 'a sum above 999999 becomes a line');
select is(pg_temp.enter(1, 1, 1, 16, 0) -> 'previous_quantity', 'null'::jsonb, 'an entry with no id never joins');

-- One line with a cost; then two of them, receipt 3.
select is(pg_temp.enter(3, 1, 1, 15.50, 10) ->> 'unit_cost', '15.50', 'a new line returns its cost');
select is(pg_temp.enter(3, 1, 1, null, 11) ->> 'unit_cost', '15.50', 'a scan with no cost joins the only line');
select is(pg_temp.enter(3, 2, 1, null, 12) -> 'previous_quantity', 'null'::jsonb, 'another product makes its own line');
select is(pg_temp.enter(3, 1, 1, 16, 13) -> 'previous_quantity', 'null'::jsonb, 'a second cost makes a second line');
select is(pg_temp.enter(3, 1, 1, null, 14) -> 'unit_cost', 'null'::jsonb, 'with two costs a scan makes a line with no cost');
delete from public.goods_receipt_lines where receipt_id = pg_temp.r(3);
select is(pg_temp.enter(3, 1, 2, 5, 10) ->> 'repeated', 'false', 'an entry whose line was deleted is entered again');

-- Costs, receipt 2 with 10 AZN extra.
select is_empty($$select * from public.last_purchase_costs(array[pg_temp.v(1), pg_temp.v(2)])$$, 'a draft is no purchase');
select pg_temp.enter(2, 1, 3, 15.50, 20), pg_temp.enter(2, 2, 3, 0, 21), pg_temp.enter(2, 2, 5, 7, 22);
select public.post_goods_receipt(pg_temp.r(2), '00000000-0000-4000-8000-0000000e1a01');
select results_eq($$select variant_id, unit_cost from public.last_purchase_costs(array[pg_temp.v(1), pg_temp.v(2)]) order by 1$$,
  $$values (pg_temp.v(1), 15.50), (pg_temp.v(2), 7.00)$$, 'the last invoice cost, and of two lines the later one');
select results_eq($$select f.landed_unit_cost from public.receipt_landed_costs(pg_temp.r(2)) f
  join public.goods_receipt_lines l on l.id = f.line_id order by l.sort_order$$,
  $$values (17.4018), (0.0000), (7.8589)$$, 'the stored unit cost with its share of the extra costs');
select is(pg_temp.err($$select pg_temp.enter(2, 1, 1, null, 23)$$), 'ST003', 'a confirmed receipt takes no lines');
select is(pg_temp.err($$select pg_temp.enter(9, 1, 1, null, 24)$$), 'P0002', 'an unknown receipt is refused');
select is(pg_temp.err($$select pg_temp.enter(3, 9, 1, null, 25)$$), '23503', 'an unknown variant is refused');

select public.reverse_goods_receipt(pg_temp.r(2), '00000000-0000-4000-8000-0000000e1a01');
select is_empty($$select * from public.last_purchase_costs(array[pg_temp.v(1)])$$, 'a reversed receipt is no purchase');
select is((select count(*) from public.receipt_landed_costs(pg_temp.r(2))), 3::bigint, 'a reversed receipt keeps its final costs');

-- Another store.
select set_config('request.jwt.claims', '{"role":"store_api","store_id":"00000000-0000-4000-8000-0000000000ff"}', true);
select is(pg_temp.err($$select pg_temp.enter(3, 1, 1, null, 26)$$), 'P0002', 'another store does not find the receipt');
select is_empty($$select * from public.receipt_landed_costs(pg_temp.r(2))$$, 'another store reads no final cost');

select * from finish();
rollback;
