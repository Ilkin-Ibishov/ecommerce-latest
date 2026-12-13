-- pgTAP tests for place_order: one transaction for stock, order, items, history and coupon redemption.
-- S4: placing reserves the units (one order_hold per tracked line) and on hand stays until courier assignment, so
-- the stock checks read available (on hand minus active holds) instead of on hand.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000f101', 'buyer-po@example.invalid');

insert into public.products (id, slug, price, stock)
values ('00000000-0000-4000-8000-00000000f201', 'place-order-t', 10, 5);
insert into public.product_variants (id, product_id, sku, price, track_stock, is_default)
values ('00000000-0000-4000-8000-00000000f301', '00000000-0000-4000-8000-00000000f201', 'PO-1', 10, true, true);
-- #321: stock comes in only on a variant with a cost, so the fixture gives its variants an opening cost.
select public.set_opening_cost(v, 1) from unnest(array['00000000-0000-4000-8000-00000000f301']::uuid[]) v;
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-00000000f301', 5, 'manual_adjustment');
insert into public.coupons (id, code, discount_type, discount_value, max_uses, max_uses_per_user, used_count)
values ('00000000-0000-4000-8000-00000000f401', 'PLACE-ORDER-T', 'fixed', 1, 1, 1, 0);

set local role service_role;

-- 1. Plain order: 2 units are held, order, item and history rows exist.
select lives_ok($$select public.place_order(
  '00000000-0000-4000-8000-00000000f501', '00000000-0000-4000-8000-00000000f101', 'Buyer', '+994501112233', 'Baku',
  20, 0, 20,
  '[{"product_id":"00000000-0000-4000-8000-00000000f201","variant_id":"00000000-0000-4000-8000-00000000f301","quantity":2,"product_price_snapshot":10,"product_title_snapshot":"T","variant_title_snapshot":"T","sku_snapshot":"PO-1","line_total":20}]'::jsonb
)$$, 'place_order places a plain order');
select is((select available_quantity from public.product_variant_availability where variant_id = '00000000-0000-4000-8000-00000000f301'), 3::numeric, 'available drops by the 2 held units');
select is((select count(*)::integer from public.order_items where order_id = '00000000-0000-4000-8000-00000000f501'), 1, 'order item inserted');
select is((select count(*)::integer from public.order_status_history where order_id = '00000000-0000-4000-8000-00000000f501' and new_status = 'pending'), 1, 'status history inserted');

-- 2. Insufficient stock: raises and leaves no order.
select throws_ok($$select public.place_order(
  '00000000-0000-4000-8000-00000000f502', '00000000-0000-4000-8000-00000000f101', 'Buyer', '+994501112233', 'Baku',
  100, 0, 100,
  '[{"product_id":"00000000-0000-4000-8000-00000000f201","variant_id":"00000000-0000-4000-8000-00000000f301","quantity":10,"product_price_snapshot":10,"product_title_snapshot":"T","variant_title_snapshot":"T","sku_snapshot":"PO-1","line_total":100}]'::jsonb
)$$, 'ST014', null, 'oversell is refused');
select is((select count(*)::integer from public.orders where id = '00000000-0000-4000-8000-00000000f502'), 0, 'no order row after refused oversell');

-- 3. Coupon: first redemption works and bumps used_count by one.
select lives_ok($$select public.place_order(
  '00000000-0000-4000-8000-00000000f503', '00000000-0000-4000-8000-00000000f101', 'Buyer', '+994501112233', 'Baku',
  10, 1, 9,
  '[{"product_id":"00000000-0000-4000-8000-00000000f201","variant_id":"00000000-0000-4000-8000-00000000f301","quantity":1,"product_price_snapshot":10,"product_title_snapshot":"T","variant_title_snapshot":"T","sku_snapshot":"PO-1","line_total":10}]'::jsonb,
  null, null, '00000000-0000-4000-8000-00000000f401'
)$$, 'order with coupon placed');
select is((select used_count from public.coupons where id = '00000000-0000-4000-8000-00000000f401'), 1, 'coupon used_count is 1');

-- 4. Second redemption hits the cap: refused, and nothing more is held.
select throws_ok($$select public.place_order(
  '00000000-0000-4000-8000-00000000f504', '00000000-0000-4000-8000-00000000f101', 'Buyer', '+994501112233', 'Baku',
  10, 1, 9,
  '[{"product_id":"00000000-0000-4000-8000-00000000f201","variant_id":"00000000-0000-4000-8000-00000000f301","quantity":1,"product_price_snapshot":10,"product_title_snapshot":"T","variant_title_snapshot":"T","sku_snapshot":"PO-1","line_total":10}]'::jsonb,
  null, null, '00000000-0000-4000-8000-00000000f401'
)$$, 'P0001', 'coupon_limit', 'global coupon cap is enforced');
select is((select available_quantity from public.product_variant_availability where variant_id = '00000000-0000-4000-8000-00000000f301'), 2::numeric, 'stock untouched by the refused coupon order');

reset role;
select * from finish();
rollback;
