-- Goods receipts: sequential numbers, one new draft from a reversed receipt, list totals, the stored reversal reason.
-- Runs as store_api with the first store's claims, as the API does. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(38);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000f1a01', 'rnc-owner@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000f1a01';
set local session_replication_role = origin;
insert into public.stores (id, slug, status) values ('00000000-0000-4000-8000-0000000f1c02', 'pgtap-rnc-2', 'active');
insert into public.suppliers (id, name) values ('00000000-0000-4000-8000-0000000f1501', 'pgTAP supplier');
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000f1b00', 'pgtap-rnc', 42);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-0000000f1b0' || n)::uuid, '00000000-0000-4000-8000-0000000f1b00', 'RNC-V' || n, 42, n = 1, true
from generate_series(1, 2) n;
-- Whatever the database already numbered this year, the test starts from 41.
insert into public.store_counters (store_id, counter_key, last_value)
values (public.default_store_id(), 'goods_receipt_' || to_char(now() at time zone 'Asia/Baku', 'YYYY'), 41)
on conflict (store_id, counter_key) do update set last_value = 41;

create function pg_temp.num(n text) returns text language sql as $$
  select 'GR-' || to_char(now() at time zone 'Asia/Baku', 'YYYY') || '-' || n $$;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlstate;
end $$;
create temp table made (k text primary key, id uuid, number text, created boolean);
grant all on made to store_api;

select ok(not has_function_privilege(r, f, 'execute'), r || ' cannot call ' || split_part(f, '(', 1))
from unnest(array['anon', 'authenticated']) r, unnest(array[
  'public.next_goods_receipt_number()', 'public.copy_reversed_goods_receipt(uuid,uuid)',
  'public.goods_receipt_totals(uuid[])']) f;
select ok(not has_function_privilege('store_api', 'public.next_store_counter(uuid,text)', 'execute'),
  'store_api still cannot call the counter itself');

select set_config('request.jwt.claims', '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}', true);
set local role store_api;

-- Numbers.
insert into made select 'a', id, receipt_number from (select gen_random_uuid() id) x,
  lateral (select null::text receipt_number) y;
with n as (insert into public.goods_receipts (supplier_id, reference_note, note, created_by)
  values ('00000000-0000-4000-8000-0000000f1501', 'INV-7', 'left dock', '00000000-0000-4000-8000-0000000f1a01') returning id, receipt_number)
update made set id = n.id, number = n.receipt_number from n where k = 'a';
select is((select number from made where k = 'a'), pg_temp.num('0042'), 'a receipt without a number gets the next one');
with n as (insert into public.goods_receipts (created_by) values ('00000000-0000-4000-8000-0000000f1a01') returning id, receipt_number)
insert into made select 'b', id, receipt_number from n;
select is((select number from made where k = 'b'), pg_temp.num('0043'), 'the next receipt gets the number after it');
insert into public.goods_receipts (receipt_number) values ('GR-MXYQ03RV');
select is((select count(*)::int from public.goods_receipts where receipt_number = 'GR-MXYQ03RV'), 1, 'an API that sends its own number still works');
delete from public.goods_receipts where id = (select id from made where k = 'b');
with n as (insert into public.goods_receipts (created_by) values ('00000000-0000-4000-8000-0000000f1a01') returning id, receipt_number)
insert into made select 'c', id, receipt_number from n;
select is((select number from made where k = 'c'), pg_temp.num('0044'), 'the number of a deleted draft is not used again');
-- Numbers of the new form that a store holds from before the counter.
insert into public.goods_receipts (receipt_number) values (pg_temp.num('0045')), (pg_temp.num('0046')), (pg_temp.num('0048'));
with n as (insert into public.goods_receipts (created_by) values ('00000000-0000-4000-8000-0000000f1a01') returning id, receipt_number)
insert into made select 'd', id, receipt_number from n;
select is((select number from made where k = 'd'), pg_temp.num('0047'), 'numbers already in use are passed over');
with n as (insert into public.goods_receipts (created_by) values ('00000000-0000-4000-8000-0000000f1a01') returning id, receipt_number)
insert into made select 'e', id, receipt_number from n;
select is((select number from made where k = 'e'), pg_temp.num('0049'), 'and the count goes on after the last of them');
reset role;
update public.store_counters set last_value = 9999 where counter_key like 'goods_receipt_%' and store_id = public.default_store_id();
set local role store_api;
select is(public.next_goods_receipt_number(), pg_temp.num('10000'), 'the 10,000th number of a year is not cut');
select set_config('request.jwt.claims', '{"role":"store_api","store_id":"00000000-0000-4000-8000-0000000f1c02"}', true);
select is(public.next_goods_receipt_number(), pg_temp.num('0001'), 'another store counts from 1');
select set_config('request.jwt.claims', '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}', true);

-- Two lines, one product twice at two costs, 10 AZN extra.
insert into public.goods_receipt_costs (receipt_id, additional_costs) select id, 10 from made where k = 'a';
select public.add_goods_receipt_line(m.id, '00000000-0000-4000-8000-0000000f1b01', 2, 15.50, 1, gen_random_uuid(), true) is not null from made m where k = 'a' \g /dev/null
select public.add_goods_receipt_line(m.id, '00000000-0000-4000-8000-0000000f1b02', 1, 60, 2, gen_random_uuid(), true) is not null from made m where k = 'a' \g /dev/null
select public.add_goods_receipt_line(m.id, '00000000-0000-4000-8000-0000000f1b01', 3, 16, 3, gen_random_uuid(), true) is not null from made m where k = 'a' \g /dev/null

-- List totals.
select results_eq(
  $$select line_count, total_quantity, lines_cost from public.goods_receipt_totals(array[(select id from made where k = 'a')])$$,
  $$values (3::bigint, 6::numeric, 139.00::numeric)$$, 'lines, units and amount of a receipt');
select is_empty($$select * from public.goods_receipt_totals(array[(select id from made where k = 'c')])$$, 'a receipt with no lines has no row');
select public.add_goods_receipt_line(m.id, '00000000-0000-4000-8000-0000000f1b02', 4, null, 1, gen_random_uuid(), true) is not null from made m where k = 'c' \g /dev/null
select is((select lines_cost from public.goods_receipt_totals(array[(select id from made where k = 'c')])), 0::numeric, 'a line with no cost counts as 0');

-- Only a reversed receipt is copied.
select is(pg_temp.err($$select public.copy_reversed_goods_receipt((select id from made where k = 'a'), null)$$), 'ST006', 'a draft is not copied');
select public.post_goods_receipt(m.id, '00000000-0000-4000-8000-0000000f1a01') from made m where k = 'a' \g /dev/null
select is(pg_temp.err($$select public.copy_reversed_goods_receipt((select id from made where k = 'a'), null)$$), 'ST006', 'a confirmed receipt is not copied');
select is(pg_temp.err($$select public.copy_reversed_goods_receipt(gen_random_uuid(), null)$$), 'P0002', 'an unknown receipt is not found');
select public.reverse_goods_receipt(m.id, '00000000-0000-4000-8000-0000000f1a01', 'Qiymət: səhv yazılıb') from made m where k = 'a' \g /dev/null

-- The reason is already stored, on every movement of the reversal.
select is(
  (select array_agg(distinct right(sm.note, -length('Reversal of receipt ' || r.receipt_number || ': ')))
   from public.goods_receipts r join public.stock_movements sm on sm.correlation_id = r.transaction_id
     and sm.reference_type = 'goods_receipt_line' and sm.reason = 'return_to_supplier'
   where r.id = (select id from made where k = 'a')),
  array['Qiymət: səhv yazılıb'], 'the reason is read back from the movements');

-- The copy.
insert into made select 'copy', (j->>'id')::uuid, j->>'receipt_number', (j->>'created')::boolean
from (select public.copy_reversed_goods_receipt((select id from made where k = 'a'), '00000000-0000-4000-8000-0000000f1a01') j) x;
select ok((select created from made where k = 'copy'), 'a reversed receipt is copied');
select is((select number from made where k = 'copy'), pg_temp.num('10001'), 'the copy has its own number');
select results_eq(
  $$select status, supplier_id, reference_note, note, created_by, posted_at from public.goods_receipts where id = (select id from made where k = 'copy')$$,
  $$values ('draft', '00000000-0000-4000-8000-0000000f1501'::uuid, 'INV-7', 'left dock', '00000000-0000-4000-8000-0000000f1a01'::uuid, null::timestamptz)$$,
  'the copy is a draft with the same supplier, invoice number and note');
select is((select copied_from_id from public.goods_receipts where id = (select id from made where k = 'copy')), (select id from made where k = 'a'), 'the copy knows its origin');
select is((select additional_costs from public.goods_receipt_costs where receipt_id = (select id from made where k = 'copy')), 10::numeric, 'extra costs are copied');
select is(
  (select string_agg(right(l.variant_id::text, 1) || ':' || l.quantity::int || '@' || c.unit_cost, ' ' order by l.sort_order)
   from public.goods_receipt_lines l join public.goods_receipt_line_costs c on c.line_id = l.id
   where l.receipt_id = (select id from made where k = 'copy')),
  '1:2@15.50 2:1@60.00 1:3@16.00', 'lines, costs and their order are copied; equal products stay apart');
select is((select sum(on_hand) from public.product_variants where product_id = '00000000-0000-4000-8000-0000000f1b00'), 0::numeric, 'a copy moves no stock');
select is((public.copy_reversed_goods_receipt((select id from made where k = 'a'), null) ->> 'id')::uuid, (select id from made where k = 'copy'), 'a second press answers with the first copy');
select is((public.copy_reversed_goods_receipt((select id from made where k = 'a'), null) ->> 'created')::boolean, false, 'and says that it was there');
select is((select count(*)::int from public.goods_receipts where copied_from_id = (select id from made where k = 'a')), 1, 'there is one copy');
delete from public.goods_receipts where id = (select id from made where k = 'copy');
select is((public.copy_reversed_goods_receipt((select id from made where k = 'a'), null) ->> 'created')::boolean, true, 'after the copy was deleted, a new one is made');

-- The copy can be confirmed and does not touch the reversed one.
select is(pg_temp.err($$select public.post_goods_receipt((select id from public.goods_receipts where copied_from_id = (select id from made where k = 'a')), '00000000-0000-4000-8000-0000000f1a01')$$), null, 'the copy can be confirmed');
select is((select sum(on_hand) from public.product_variants where product_id = '00000000-0000-4000-8000-0000000f1b00'), 6::numeric, 'its goods are in stock once');
select is((select status from public.goods_receipts where id = (select id from made where k = 'a')), 'reversed', 'the first receipt stays reversed');

-- Another store.
select set_config('request.jwt.claims', '{"role":"store_api","store_id":"00000000-0000-4000-8000-0000000f1c02"}', true);
select is(pg_temp.err(format('select public.copy_reversed_goods_receipt(%L, null)', (select id from made where k = 'a'))), 'P0002', 'another store cannot copy it');
select is_empty(format('select * from public.goods_receipt_totals(array[%L::uuid])', (select id from made where k = 'a')), 'another store reads no totals of it');

select * from finish();
rollback;
