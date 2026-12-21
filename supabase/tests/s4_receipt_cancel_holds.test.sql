-- S4 audit fix, finding 8 (docs/archive/audits/claude-s4-stock-flows-audit-counts-cost-proof.md; rules §3 "placing an online
-- order always needs available stock", "a cancel is allowed only while all its quantity is still on hand"): a goods
-- receipt cancel must leave on hand at or above what active holds (online orders and deposits) keep, else it is
-- refused like a short item (ST008, naming the item) and nothing changes.
-- Variant ids use the prefix 00000000-0000-4000-8000-0000000d7. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000d7a01', 's4rc-owner@example.invalid'),
  ('00000000-0000-4000-8000-0000000d7a03', 's4rc-buyer@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000d7a01';
set local session_replication_role = origin;
update public.site_settings set allow_negative_stock = false where store_id = '00000000-0000-4000-8000-000000000001';

-- V1 and V2 tracked, cost 5; V2 has 1 unit before its receipt.
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000d7b00', 'pgtap-s4-rc', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-0000000d7b0' || n)::uuid, '00000000-0000-4000-8000-0000000d7b00', 'S4RC-V' || n, 10, n = 1, true
from generate_series(1, 2) n;
select public.set_opening_cost(('00000000-0000-4000-8000-0000000d7b0' || n)::uuid, 5) from generate_series(1, 2) n;
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-0000000d7b02', 1, 'manual_adjustment');

create function pg_temp.v(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000000d7b0' || n)::uuid $$;
create function pg_temp.on_hand(n int) returns numeric language sql as $$
  select on_hand from public.product_variants where id = pg_temp.v(n) $$;
-- A posted receipt of q units of variant n.
create function pg_temp.receipt(p_id uuid, n int, q int) returns uuid language plpgsql as $$
begin
  insert into public.goods_receipts (id, receipt_number, status, created_by, posting_date)
  values (p_id, 'GR-S4RC-' || right(p_id::text, 2), 'draft', '00000000-0000-4000-8000-0000000d7a01', now());
  insert into public.goods_receipt_lines (id, receipt_id, variant_id, quantity, sort_order)
  values (gen_random_uuid(), p_id, pg_temp.v(n), q, 1);
  insert into public.goods_receipt_line_costs (line_id, unit_cost)
  select l.id, 5 from public.goods_receipt_lines l where l.receipt_id = p_id;
  perform public.post_goods_receipt(p_id, '00000000-0000-4000-8000-0000000d7a01');
  return p_id;
end $$;
create function pg_temp.cancel(p_id uuid) returns void language sql as $$
  select public.reverse_goods_receipt(p_id, '00000000-0000-4000-8000-0000000d7a01') $$;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlerrm;
end $$;
-- An online order of q units of variant n (holds them).
create function pg_temp.order(p_id uuid, n int, q int) returns uuid language sql as $$
  select public.place_order(p_id, '00000000-0000-4000-8000-0000000d7a03', 'Buyer S4', '+994500000077', 'Baku',
    q * 10, 0, q * 10 + 5,
    jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-0000000d7b00', 'variant_id', pg_temp.v(n),
      'quantity', q, 'product_price_snapshot', 10, 'product_title_snapshot', 'S4 item', 'variant_title_snapshot', null,
      'sku_snapshot', null, 'line_total', q * 10)), null, 5, null) $$;

-- The auditor's scenario: 5 received, an online order holds all 5, the owner cancels the receipt.
select pg_temp.receipt('00000000-0000-4000-8000-0000000d7d01', 1, 5);
select pg_temp.order('00000000-0000-4000-8000-0000000d7e01', 1, 5);
select throws_ok($$select pg_temp.cancel('00000000-0000-4000-8000-0000000d7d01')$$, 'ST008', null,
  'F8: a cancel that takes held units is refused');
select matches((select pg_temp.err($q$select pg_temp.cancel('00000000-0000-4000-8000-0000000d7d01')$q$)), 'S4RC-V1.*5[.]000 held',
  'F8: the refusal names the item and what is held');
select is((select status from public.goods_receipts where id = '00000000-0000-4000-8000-0000000d7d01') || '/' || pg_temp.on_hand(1),
  'posted/5.000', 'F8: nothing changes');
-- Once the order is cancelled (its holds released) the receipt can be cancelled.
select null::void from public.set_order_status('00000000-0000-4000-8000-0000000d7e01', 'cancelled',
  '00000000-0000-4000-8000-0000000d7a01');
select lives_ok($$select pg_temp.cancel('00000000-0000-4000-8000-0000000d7d01')$$, 'F8: with nothing held it cancels');
select is(pg_temp.on_hand(1), 0::numeric, 'F8: the 5 units go back');

-- A hold covered by the units that stay is no reason to refuse: V2 has 1 + 3 received, a deposit hold of 1.
select pg_temp.receipt('00000000-0000-4000-8000-0000000d7d02', 2, 3);
select null::void from public.create_reservation(pg_temp.v(2), 1, 'Customer', '+994500000078', 10, 2, 'deposit', null, null,
  '00000000-0000-4000-8000-0000000d7a01', null);
select lives_ok($$select pg_temp.cancel('00000000-0000-4000-8000-0000000d7d02')$$,
  'F8: a cancel that leaves the held unit on hand goes through');
select is(pg_temp.on_hand(2), 1::numeric, 'F8: the held unit stays');
-- One more hold than stays: refused.
select pg_temp.receipt('00000000-0000-4000-8000-0000000d7d03', 2, 2);
select null::void from public.create_reservation(pg_temp.v(2), 1, 'Customer', '+994500000079', 10, 2, 'deposit', null, null,
  '00000000-0000-4000-8000-0000000d7a01', null);
select throws_ok($$select pg_temp.cancel('00000000-0000-4000-8000-0000000d7d03')$$, 'ST008', null,
  'F8: a cancel that leaves on hand under the deposit holds is refused');
select is((select count(*)::int from public.product_variants pv where pv.id::text like '00000000-0000-4000-8000-0000000d7b0%'
    and pv.on_hand <> (select coalesce(sum(sm.quantity_delta), 0) from public.stock_movements sm where sm.variant_id = pv.id)),
  0, 'on hand equals the ledger for every variant of the file');

select * from finish();
rollback;
