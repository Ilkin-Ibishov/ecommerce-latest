-- #321 (S3 open item 6), rules §3: stock that comes in at the running average needs a cost. The cost engine refuses
-- (ST060) such a stock-in on a variant with no cost, unless the owner ticked "pulsuz". Stock-ins that carry their own
-- cost (a goods receipt) and stock going out are not affected. Variant ids use the prefix
-- 00000000-0000-4000-8000-000000048b. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000048a01', 's4c-owner@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000048a01';
set local session_replication_role = origin;
update public.site_settings set allow_negative_stock = true where store_id = '00000000-0000-4000-8000-000000000001';

-- V1 no cost row, V2 a cost row at 0 with no tick (as made before S3), V3 free, V4 cost 4, V5 receipt, V6 service.
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000048b00', 'pgtap-cost-guard', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-000000048b0' || n)::uuid, '00000000-0000-4000-8000-000000048b00', 'S4C-V' || n, 10,
       n = 1, n <> 6
from generate_series(1, 6) n;
set local session_replication_role = replica;
insert into public.variant_costs (variant_id, cost_price, avg_cost)
values ('00000000-0000-4000-8000-000000048b02', 0, 0);
set local session_replication_role = origin;
select public.set_opening_cost('00000000-0000-4000-8000-000000048b03', 0, true);
select public.set_opening_cost('00000000-0000-4000-8000-000000048b04', 4);

create function pg_temp.move(p_v int, p_q int, p_reason text) returns void language sql as $$
  insert into public.stock_movements (variant_id, quantity_delta, reason)
  values (('00000000-0000-4000-8000-000000048b0' || p_v)::uuid, p_q, p_reason::public.stock_movement_reason) $$;

-- No cost: every stock-in at the average is refused.
select throws_ok($$select pg_temp.move(1, 5, 'manual_adjustment')$$, 'ST060', null,
  'an adjustment in on a variant with no cost row is refused');
select throws_ok($$select pg_temp.move(1, 5, 'stocktake_correction')$$, 'ST060', null,
  'a count up on a variant with no cost row is refused');
select throws_ok($$select pg_temp.move(1, 5, 'opening_balance')$$, 'ST060', null,
  'an opening balance with no opening cost is refused');
select throws_ok($$select pg_temp.move(2, 5, 'manual_adjustment')$$, 'ST060', null,
  'a cost row at 0 without the free tick is no cost');
select is((select count(*)::int from public.stock_movements where variant_id::text like '00000000-0000-4000-8000-000000048b0%'),
  0, 'nothing was written');

-- With a cost, or the free tick, stock comes in.
select lives_ok($$select pg_temp.move(3, 5, 'manual_adjustment')$$, 'a free item takes stock in at 0');
select is((select smc.unit_cost from public.stock_movement_costs smc
  where smc.variant_id = '00000000-0000-4000-8000-000000048b03'), 0.0000::numeric(12,4), 'at cost 0');
select lives_ok($$select pg_temp.move(4, 5, 'stocktake_correction')$$, 'an item with an opening cost takes stock in');
select is((select smc.unit_cost from public.stock_movement_costs smc
  where smc.variant_id = '00000000-0000-4000-8000-000000048b04'), 4.0000::numeric(12,4), 'at its opening cost');

-- A goods receipt carries its own cost; afterwards the item has an average and adjusts in at it.
insert into public.goods_receipts (id, receipt_number, status, created_by, posting_date)
values ('00000000-0000-4000-8000-000000048c01', 'GR-S4C-1', 'draft', '00000000-0000-4000-8000-000000048a01', now());
insert into public.goods_receipt_lines (id, receipt_id, variant_id, quantity, sort_order)
values ('00000000-0000-4000-8000-000000048c02', '00000000-0000-4000-8000-000000048c01',
        '00000000-0000-4000-8000-000000048b05', 3, 1);
insert into public.goods_receipt_line_costs (line_id, unit_cost) values ('00000000-0000-4000-8000-000000048c02', 6);
select lives_ok($$select public.post_goods_receipt('00000000-0000-4000-8000-000000048c01',
  '00000000-0000-4000-8000-000000048a01')$$, 'a goods receipt brings stock in on an item with no cost');
select lives_ok($$select pg_temp.move(5, 2, 'manual_adjustment')$$, 'then an adjustment in is allowed');
select is((select avg_cost from public.variant_costs where variant_id = '00000000-0000-4000-8000-000000048b05'),
  6.0000::numeric(12,4), 'at the receipt''s cost');

-- Stock going out is not checked.
select lives_ok($$select pg_temp.move(1, -1, 'manual_adjustment')$$, 'an item with no cost can still go out');

-- Ledger invariant for this file's variants.
select is_empty($$select sm.id from public.stock_movements sm where sm.variant_id::text like '00000000-0000-4000-8000-000000048b%'
  and not exists (select 1 from public.stock_movement_costs c where c.movement_id = sm.id)$$, 'every movement is valued');

select * from finish();
rollback;
