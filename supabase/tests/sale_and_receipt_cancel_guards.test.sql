-- S3 open items 14 and 15 (docs/archive/audits/s3-freeze-cost-notes.md), built in S4 WP4.
-- 14: a till sale posted earlier cannot be set back to needs_owner (and so repriced at approval) by a direct write;
--     post_counter_sale still parks a sale it cannot post, in its own transaction.
-- 15: reverse_goods_receipt needs stock.adjust in the database (RB001 since #539; was owner only, ST076).
-- Variant ids use the prefix 00000000-0000-4000-8000-000000049b. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000049a01', 's4g-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000049a02', 's4g-seller@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000049a01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-000000049a02';
set local session_replication_role = origin;
update public.site_settings set allow_negative_stock = false where store_id = '00000000-0000-4000-8000-000000000001';

-- V1 a service (tracks no stock), V2 a tracked item with cost 5 and nothing on hand.
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000049b00', 'pgtap-s4-guards', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000000049b01', '00000000-0000-4000-8000-000000049b00', 'S4G-SVC', 10, true, false),
       ('00000000-0000-4000-8000-000000049b02', '00000000-0000-4000-8000-000000049b00', 'S4G-V2', 10, false, true);
select public.set_opening_cost('00000000-0000-4000-8000-000000049b02', 5);

create function pg_temp.sell(p_id uuid, p_v uuid, p_q int) returns text language sql as $$
  select public.post_counter_sale(jsonb_build_object('id', p_id, 'sold_at', now(), 'payment_method', 'cash',
    'note', null, 'displayed_total', p_q * 10, 'bundle_discount', 0, 'owner_discount', 0, 'total_amount', p_q * 10,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', p_v, 'quantity', p_q,
      'charged_unit_price', 10, 'bundle_id', null, 'net_line_total', p_q * 10))),
    'h-' || p_id, '00000000-0000-4000-8000-000000049a02')->>'status' $$;

-- 14. A services-only sale posts with no movement; written in an earlier transaction, it stays posted.
select is(pg_temp.sell('00000000-0000-4000-8000-000000049c01', '00000000-0000-4000-8000-000000049b01', 1), 'posted',
  'a services-only sale posts');
set local session_replication_role = replica;
update public.counter_sales set created_at = now() - interval '1 hour' where id = '00000000-0000-4000-8000-000000049c01';
set local session_replication_role = origin;
set local role service_role;
select throws_ok($$update public.counter_sales set status = 'needs_owner', needs_owner_reason = 'on_hand'
  where id = '00000000-0000-4000-8000-000000049c01'$$, '55000', null,
  'the service role cannot set a posted sale back to needs_owner');
reset role;
select is((select status from public.counter_sales where id = '00000000-0000-4000-8000-000000049c01'), 'posted',
  'the sale is still posted');
select lives_ok($$select public.void_counter_sale('00000000-0000-4000-8000-000000049c01', 'guard test',
  '00000000-0000-4000-8000-000000049a01')$$, 'the owner can still void it the same day');

-- 14. post_counter_sale still parks a sale it cannot post, and the owner still approves it.
select is(pg_temp.sell('00000000-0000-4000-8000-000000049c02', '00000000-0000-4000-8000-000000049b02', 2), 'needs_owner',
  'a sale short on hand is parked for the owner');
insert into public.goods_receipts (id, receipt_number, status, created_by, posting_date)
values ('00000000-0000-4000-8000-000000049d01', 'GR-S4G-1', 'draft', '00000000-0000-4000-8000-000000049a01', now());
insert into public.goods_receipt_lines (id, receipt_id, variant_id, quantity, sort_order)
values ('00000000-0000-4000-8000-000000049d02', '00000000-0000-4000-8000-000000049d01',
        '00000000-0000-4000-8000-000000049b02', 5, 1);
insert into public.goods_receipt_line_costs (line_id, unit_cost) values ('00000000-0000-4000-8000-000000049d02', 5);
select public.post_goods_receipt('00000000-0000-4000-8000-000000049d01', '00000000-0000-4000-8000-000000049a01');
select lives_ok($$select public.post_pending_counter_sale('00000000-0000-4000-8000-000000049c02',
  '00000000-0000-4000-8000-000000049a01')$$, 'the owner approves the parked sale');

-- 15. Only the owner cancels a confirmed receipt.
insert into public.goods_receipts (id, receipt_number, status, created_by, posting_date)
values ('00000000-0000-4000-8000-000000049d03', 'GR-S4G-2', 'draft', '00000000-0000-4000-8000-000000049a01', now());
insert into public.goods_receipt_lines (id, receipt_id, variant_id, quantity, sort_order)
values ('00000000-0000-4000-8000-000000049d04', '00000000-0000-4000-8000-000000049d03',
        '00000000-0000-4000-8000-000000049b02', 4, 1);
insert into public.goods_receipt_line_costs (line_id, unit_cost) values ('00000000-0000-4000-8000-000000049d04', 7);
select public.post_goods_receipt('00000000-0000-4000-8000-000000049d03', '00000000-0000-4000-8000-000000049a01');
select throws_ok($$select public.reverse_goods_receipt('00000000-0000-4000-8000-000000049d03',
  '00000000-0000-4000-8000-000000049a02', 'seller')$$, 'RB001', null, 'a seller cannot cancel a confirmed receipt');
select throws_ok($$select public.reverse_goods_receipt('00000000-0000-4000-8000-000000049d03',
  '00000000-0000-4000-8000-000000049a99', 'nobody')$$, 'RB001', null, 'an unknown actor cannot either');
select lives_ok($$select public.reverse_goods_receipt('00000000-0000-4000-8000-000000049d03',
  '00000000-0000-4000-8000-000000049a01', 'owner')$$, 'the owner can');
select is((select status from public.goods_receipts where id = '00000000-0000-4000-8000-000000049d03'), 'reversed',
  'the receipt is cancelled');

select * from finish();
rollback;
