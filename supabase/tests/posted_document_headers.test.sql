-- Stock audit AR-12: posted receipt, stocktake and counter sale headers move only along their own path,
-- and counter sale lines cannot be rewritten or deleted. The posting RPCs still work.
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000005a1', 'doc-owner@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000005a1';
set local session_replication_role = origin;

insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000005b0', 'pgtap-doc-headers', 10);
insert into public.product_variants (id, product_id, price, is_default)
values ('00000000-0000-4000-8000-0000000005b1', '00000000-0000-4000-8000-0000000005b0', 10, true);

-- Goods receipt: draft -> posted -> reversed, nothing else.
insert into public.goods_receipts (id, receipt_number, status, created_by)
values ('00000000-0000-4000-8000-0000000005c1', 'GR-HDR-1', 'draft', '00000000-0000-4000-8000-0000000005a1');
insert into public.goods_receipt_lines (id, receipt_id, variant_id, quantity)
values ('00000000-0000-4000-8000-0000000005c2', '00000000-0000-4000-8000-0000000005c1', '00000000-0000-4000-8000-0000000005b1', 5);
insert into public.goods_receipt_line_costs (line_id, unit_cost) values ('00000000-0000-4000-8000-0000000005c2', 4);

select lives_ok($$update public.goods_receipts set note = 'draft note' where id = '00000000-0000-4000-8000-0000000005c1'$$,
  'a draft receipt can be edited');
select lives_ok($$select public.post_goods_receipt('00000000-0000-4000-8000-0000000005c1', '00000000-0000-4000-8000-0000000005a1')$$,
  'post_goods_receipt still posts');
select throws_ok($$update public.goods_receipts set status = 'draft' where id = '00000000-0000-4000-8000-0000000005c1'$$,
  '55000', null, 'a posted receipt cannot go back to draft');
select throws_ok($$update public.goods_receipts set note = 'changed' where id = '00000000-0000-4000-8000-0000000005c1'$$,
  '55000', null, 'a posted receipt cannot be edited');
select throws_ok($$update public.goods_receipts set status = 'reversed', note = 'x' where id = '00000000-0000-4000-8000-0000000005c1'$$,
  '55000', null, 'a reversal cannot change other columns');
select lives_ok($$select public.reverse_goods_receipt('00000000-0000-4000-8000-0000000005c1', '00000000-0000-4000-8000-0000000005a1', 'test')$$,
  'reverse_goods_receipt still reverses');
select throws_ok($$update public.goods_receipts set status = 'posted' where id = '00000000-0000-4000-8000-0000000005c1'$$,
  '55000', null, 'a reversed receipt cannot be posted again');

-- Stocktake: draft -> posted | cancelled, then fixed.
insert into public.stocktakes (id, stocktake_number, title, status, created_by)
values ('00000000-0000-4000-8000-0000000005d1', 'ST-HDR-1', 'Header guard', 'draft', '00000000-0000-4000-8000-0000000005a1');
select lives_ok($$update public.stocktakes set status = 'cancelled' where id = '00000000-0000-4000-8000-0000000005d1'$$,
  'a draft stocktake can be cancelled');
select throws_ok($$update public.stocktakes set status = 'draft' where id = '00000000-0000-4000-8000-0000000005d1'$$,
  '55000', null, 'a cancelled stocktake cannot be reopened');

-- Counter sale: lines and totals are fixed once posted.
insert into public.stock_movements (variant_id, quantity_delta, reason, actor_id)
values ('00000000-0000-4000-8000-0000000005b1', 1, 'opening_balance', '00000000-0000-4000-8000-0000000005a1');
set local role service_role;
select is(
  public.post_counter_sale(jsonb_build_object(
    'id', '00000000-0000-4000-8000-0000000005e1'::uuid, 'sold_at', '2026-12-13T10:00:00Z', 'payment_method', 'cash',
    'total_amount', 10.00, 'displayed_total', 10.00,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', '00000000-0000-4000-8000-0000000005b1'::uuid,
      'quantity', 1, 'charged_unit_price', 10.00, 'bundle_id', null, 'net_line_total', 10.00))),
    'hash-hdr-1', '00000000-0000-4000-8000-0000000005a1'::uuid) ->> 'status',
  'posted', 'post_counter_sale still posts');
select is(
  public.post_counter_sale(jsonb_build_object(
    'id', '00000000-0000-4000-8000-0000000005e2'::uuid, 'sold_at', '2026-12-13T10:05:00Z', 'payment_method', 'cash',
    'total_amount', 10.00, 'displayed_total', 10.00,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', '00000000-0000-4000-8000-0000000005b1'::uuid,
      'quantity', 1, 'charged_unit_price', 10.00, 'bundle_id', null, 'net_line_total', 10.00))),
    'hash-hdr-2', '00000000-0000-4000-8000-0000000005a1'::uuid) ->> 'status',
  'needs_owner', 'a sale with no stock is still parked for the owner');
reset role;

select throws_ok($$update public.counter_sale_lines set net_line_total = 1 where sale_id = '00000000-0000-4000-8000-0000000005e1'$$,
  '55000', null, 'a posted sale line total cannot be rewritten');
select throws_ok($$delete from public.counter_sale_lines where sale_id = '00000000-0000-4000-8000-0000000005e1'$$,
  '55000', null, 'a sale line cannot be deleted');
select throws_ok($$update public.counter_sales set total_amount = 1 where id = '00000000-0000-4000-8000-0000000005e1'$$,
  '55000', null, 'a posted sale total cannot be rewritten');
select throws_ok($$update public.counter_sales set status = 'needs_owner', needs_owner_reason = 'on_hand' where id = '00000000-0000-4000-8000-0000000005e1'$$,
  '55000', null, 'a sale with stock movements cannot be parked');
select lives_ok($$select public.void_counter_sale('00000000-0000-4000-8000-0000000005e1', 'test void', '00000000-0000-4000-8000-0000000005a1')$$,
  'void_counter_sale still voids');
select throws_ok($$update public.counter_sales set status = 'posted' where id = '00000000-0000-4000-8000-0000000005e1'$$,
  '55000', null, 'a voided sale cannot be posted again');

-- The owner posts the parked sale once stock is there again.
insert into public.stock_movements (variant_id, quantity_delta, reason, actor_id)
values ('00000000-0000-4000-8000-0000000005b1', 1, 'opening_balance', '00000000-0000-4000-8000-0000000005a1');
select is(
  public.post_pending_counter_sale('00000000-0000-4000-8000-0000000005e2', '00000000-0000-4000-8000-0000000005a1') ->> 'status',
  'posted', 'post_pending_counter_sale still posts a parked sale');

select * from finish();
rollback;
