-- S4 audit fix, finding 3 (docs/archive/audits/claude-s4-stock-flows-audit-counts-cost-proof.md): decided to keep a goods
-- receipt line at unit cost 0 allowed with no "pulsuz" tick, because the line copies the supplier's document (a free
-- sample on the invoice) [delegated 2026-12-14, S4; rules §3]. This pins it: the receipt posts and its units come in
-- at 0, lowering the average. Variant ids use the prefix 00000000-0000-4000-8000-0000000d8. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000d8a01', 's4rz-owner@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000d8a01';
set local session_replication_role = origin;

-- One tracked item at cost 5 with 2 units.
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000d8b00', 'pgtap-s4-rz', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-0000000d8b01', '00000000-0000-4000-8000-0000000d8b00', 'S4RZ-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-0000000d8b01', 5);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-0000000d8b01', 2, 'opening_balance');

-- A receipt of 2 units at unit cost 0.
insert into public.goods_receipts (id, receipt_number, status, created_by, posting_date)
values ('00000000-0000-4000-8000-0000000d8d01', 'GR-S4RZ-01', 'draft', '00000000-0000-4000-8000-0000000d8a01', now());
insert into public.goods_receipt_lines (id, receipt_id, variant_id, quantity, sort_order)
values ('00000000-0000-4000-8000-0000000d8c01', '00000000-0000-4000-8000-0000000d8d01',
  '00000000-0000-4000-8000-0000000d8b01', 2, 1);
insert into public.goods_receipt_line_costs (line_id, unit_cost) values ('00000000-0000-4000-8000-0000000d8c01', 0);

select lives_ok($$select public.post_goods_receipt('00000000-0000-4000-8000-0000000d8d01',
  '00000000-0000-4000-8000-0000000d8a01')$$, 'F3: a receipt line at cost 0 posts with no free tick');
select is((select status from public.goods_receipts where id = '00000000-0000-4000-8000-0000000d8d01'), 'posted',
  'F3: the receipt is posted');
select is((select on_hand from public.product_variants where id = '00000000-0000-4000-8000-0000000d8b01'), 4.000,
  'F3: its units are on hand');
select is((select avg_cost from public.variant_costs where variant_id = '00000000-0000-4000-8000-0000000d8b01'), 2.5000,
  'F3: they come in at 0, so the average of 2 at 5 and 2 at 0 is 2.50');

select * from finish();
rollback;
