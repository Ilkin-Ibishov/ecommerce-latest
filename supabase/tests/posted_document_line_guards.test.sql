-- STK-004 / API-003: Lines and line costs can be mutated only while the parent
-- receipt or stocktake is a draft; posted/reversed/cancelled documents are immutable,
-- while post_goods_receipt, reverse_goods_receipt, and post_stocktake still succeed.
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin-stk@example.invalid'),
  ('00000000-0000-4000-8000-0000000000a2', 'staff-stk@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin' where id = '00000000-0000-4000-8000-0000000000a1';
update public.users set role = 'staff' where id = '00000000-0000-4000-8000-0000000000a2';
set local session_replication_role = origin;

insert into public.products (id, slug, price) values
  ('00000000-0000-4000-8000-0000000000b1', 'pgtap-doc-guards', 20.00);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000b1', 'GR-GUARD-1', 20.00, true, true),
  ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000b1', 'ST-GUARD-1', 20.00, false, true);
-- #321: stock comes in only on a variant with a cost, so the fixture gives its variants an opening cost.
select public.set_opening_cost(pv.id, 1) from public.product_variants pv where pv.product_id = '00000000-0000-4000-8000-0000000000b1';

insert into public.goods_receipts (id, receipt_number, status, created_by) values
  ('00000000-0000-4000-8000-0000000000c1', 'GR-GUARD-POST', 'draft', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000c3', 'GR-GUARD-DRAFT', 'draft', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000c4', 'GR-GUARD-DEL', 'draft', '00000000-0000-4000-8000-0000000000a1');

insert into public.stocktakes (id, stocktake_number, title, status, created_by) values
  ('00000000-0000-4000-8000-0000000000d1', 'ST-GUARD-POST', 'Post Guard', 'draft', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000d3', 'ST-GUARD-DRAFT', 'Draft Guard', 'draft', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000d4', 'ST-GUARD-DEL', 'Del Guard', 'draft', '00000000-0000-4000-8000-0000000000a1');

-- 1. Draft operations succeed as staff/admin (including cascade delete of drafts).
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}';

select lives_ok(
  $$insert into public.goods_receipt_lines (id, receipt_id, variant_id, quantity)
    values ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000b2', 4)$$,
  'staff can insert line into draft goods receipt');
select lives_ok(
  $$update public.goods_receipt_lines set quantity = 5 where id = '00000000-0000-4000-8000-0000000000c2'$$,
  'staff can update line on draft goods receipt');

insert into public.goods_receipt_lines (id, receipt_id, variant_id, quantity) values
  ('00000000-0000-4000-8000-0000000000c5', '00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-0000000000b2', 1),
  ('00000000-0000-4000-8000-0000000000c6', '00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-0000000000b2', 2);

select lives_ok(
  $$insert into public.stocktake_lines (id, stocktake_id, variant_id, counter_id, counted_quantity)
    values ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000a2', 2)$$,
  'staff can insert line into draft stocktake');
select lives_ok(
  $$update public.stocktake_lines set counted_quantity = 3 where id = '00000000-0000-4000-8000-0000000000d2'$$,
  'staff can update line on draft stocktake');

insert into public.stocktake_lines (id, stocktake_id, variant_id, counter_id, counted_quantity) values
  ('00000000-0000-4000-8000-0000000000d5', '00000000-0000-4000-8000-0000000000d4', '00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000a2', 1),
  ('00000000-0000-4000-8000-0000000000d6', '00000000-0000-4000-8000-0000000000d4', '00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000a2', 1);
select lives_ok(
  $$delete from public.stocktake_lines where id = '00000000-0000-4000-8000-0000000000d5'$$,
  'staff can delete line from draft stocktake');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
select lives_ok(
  $$insert into public.goods_receipt_line_costs (line_id, unit_cost)
    values ('00000000-0000-4000-8000-0000000000c2', 3.50),
           ('00000000-0000-4000-8000-0000000000c5', 2.00),
           ('00000000-0000-4000-8000-0000000000c6', 2.00)$$,
  'admin can insert line costs on draft receipts');
select lives_ok(
  $$update public.goods_receipt_line_costs set unit_cost = 4.00
    where line_id = '00000000-0000-4000-8000-0000000000c2'$$,
  'admin can update line cost on draft receipt');
select lives_ok(
  $$delete from public.goods_receipt_lines where id = '00000000-0000-4000-8000-0000000000c5'$$,
  'deleting draft receipt line cascades to its cost row');
select lives_ok(
  $$delete from public.goods_receipts where id = '00000000-0000-4000-8000-0000000000c4'$$,
  'deleting draft receipt cascades to lines and costs');
select lives_ok(
  $$delete from public.stocktakes where id = '00000000-0000-4000-8000-0000000000d4'$$,
  'deleting draft stocktake cascades to its lines');

-- 2. Posting RPCs succeed cleanly.
reset role;
reset request.jwt.claims;
set local role service_role;

select lives_ok(
  $$select public.post_goods_receipt('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000a1')$$,
  'post_goods_receipt succeeds with line guards active');
select is(
  (select status from public.goods_receipts where id = '00000000-0000-4000-8000-0000000000c1'),
  'posted', 'receipt is now posted');
select lives_ok(
  $$select public.post_stocktake('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000a1')$$,
  'post_stocktake succeeds with line guards active');
select is(
  (select status from public.stocktakes where id = '00000000-0000-4000-8000-0000000000d1'),
  'posted', 'stocktake is now posted');

-- Seed one draft line on each draft document for cross-document reparenting tests.
insert into public.goods_receipt_lines (id, receipt_id, variant_id, quantity) values
  ('00000000-0000-4000-8000-0000000000c7', '00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-0000000000b2', 1);
insert into public.stocktake_lines (id, stocktake_id, variant_id, counter_id, counted_quantity) values
  ('00000000-0000-4000-8000-0000000000d7', '00000000-0000-4000-8000-0000000000d3', '00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000a2', 1);

-- 3. Posted receipt lines, costs, stocktake lines, and headers are protected even under service_role.
select throws_ok(
  $$insert into public.goods_receipt_lines (receipt_id, variant_id, quantity)
    values ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000b2', 1)$$,
  '55000', null, 'cannot insert line into posted receipt');
select throws_ok(
  $$update public.goods_receipt_lines set quantity = 99 where id = '00000000-0000-4000-8000-0000000000c2'$$,
  '55000', null, 'cannot update line on posted receipt');
select throws_ok(
  $$update public.goods_receipt_lines set receipt_id = '00000000-0000-4000-8000-0000000000c3'
    where id = '00000000-0000-4000-8000-0000000000c2'$$,
  '55000', null, 'cannot move line out of posted receipt');
select throws_ok(
  $$update public.goods_receipt_lines set receipt_id = '00000000-0000-4000-8000-0000000000c1'
    where id = '00000000-0000-4000-8000-0000000000c7'$$,
  '55000', null, 'cannot move draft line into posted receipt');
select throws_ok(
  $$delete from public.goods_receipt_lines where id = '00000000-0000-4000-8000-0000000000c2'$$,
  '55000', null, 'cannot delete line from posted receipt');
select throws_ok(
  $$delete from public.goods_receipts where id = '00000000-0000-4000-8000-0000000000c1'$$,
  '55000', null, 'cannot delete posted receipt header');

select throws_ok(
  $$insert into public.goods_receipt_line_costs (line_id, unit_cost)
    values ('00000000-0000-4000-8000-0000000000c2', 1.00)$$,
  '55000', null, 'cannot insert cost for posted receipt line');
select throws_ok(
  $$update public.goods_receipt_line_costs set unit_cost = 0 where line_id = '00000000-0000-4000-8000-0000000000c2'$$,
  '55000', null, 'cannot update cost of posted receipt line');
select throws_ok(
  $$delete from public.goods_receipt_line_costs where line_id = '00000000-0000-4000-8000-0000000000c2'$$,
  '55000', null, 'cannot delete cost of posted receipt line');

select throws_ok(
  $$insert into public.stocktake_lines (stocktake_id, variant_id, counter_id, counted_quantity)
    values ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000a2', 1)$$,
  '55000', null, 'cannot insert line into posted stocktake');
select throws_ok(
  $$update public.stocktake_lines set counted_quantity = 99 where id = '00000000-0000-4000-8000-0000000000d2'$$,
  '55000', null, 'cannot update line on posted stocktake');
select throws_ok(
  $$update public.stocktake_lines set stocktake_id = '00000000-0000-4000-8000-0000000000d3'
    where id = '00000000-0000-4000-8000-0000000000d2'$$,
  '55000', null, 'cannot move line out of posted stocktake');
select throws_ok(
  $$update public.stocktake_lines set stocktake_id = '00000000-0000-4000-8000-0000000000d1'
    where id = '00000000-0000-4000-8000-0000000000d7'$$,
  '55000', null, 'cannot move draft line into posted stocktake');
select throws_ok(
  $$delete from public.stocktake_lines where id = '00000000-0000-4000-8000-0000000000d2'$$,
  '55000', null, 'cannot delete line from posted stocktake');
select throws_ok(
  $$delete from public.stocktakes where id = '00000000-0000-4000-8000-0000000000d1'$$,
  '55000', null, 'cannot delete posted stocktake header');

-- 4. Reversing the posted receipt still succeeds, and reversed receipt lines remain protected.
select lives_ok(
  $$select public.reverse_goods_receipt('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000a1', 'Test reversal')$$,
  'reverse_goods_receipt succeeds with line guards active');
select throws_ok(
  $$update public.goods_receipt_lines set quantity = 1 where id = '00000000-0000-4000-8000-0000000000c2'$$,
  '55000', null, 'cannot update line on reversed receipt');

select * from finish();
rollback;
