-- Stock audit AR-13: a retried order reuses its order id (the API derives it from the Idempotency-Key).
-- The retry hits orders_pkey and the whole call rolls back, so stock is held once (S4: placing holds the units;
-- before S4 it took them out of on hand).
begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000006a1', 'retry-buyer@example.invalid');
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000006b0', 'pgtap-order-retry', 10);
insert into public.product_variants (id, product_id, sku, price, track_stock, is_default)
values ('00000000-0000-4000-8000-0000000006b1', '00000000-0000-4000-8000-0000000006b0', 'RETRY-1', 10, true, true);
-- #321: stock comes in only on a variant with a cost, so the fixture gives its variants an opening cost.
select public.set_opening_cost(v, 1) from unnest(array['00000000-0000-4000-8000-0000000006b1']::uuid[]) v;
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-0000000006b1', 5, 'manual_adjustment');

set local role service_role;
select lives_ok($$select public.place_order(
  '00000000-0000-4000-8000-0000000006c1', '00000000-0000-4000-8000-0000000006a1', 'Buyer', '+994501112233', 'Baku',
  20, 0, 20,
  '[{"product_id":"00000000-0000-4000-8000-0000000006b0","variant_id":"00000000-0000-4000-8000-0000000006b1","quantity":2,"product_price_snapshot":10,"product_title_snapshot":"T","variant_title_snapshot":"T","sku_snapshot":"RETRY-1","line_total":20}]'::jsonb
)$$, 'the first attempt places the order');
select throws_ok($$select public.place_order(
  '00000000-0000-4000-8000-0000000006c1', '00000000-0000-4000-8000-0000000006a1', 'Buyer', '+994501112233', 'Baku',
  20, 0, 20,
  '[{"product_id":"00000000-0000-4000-8000-0000000006b0","variant_id":"00000000-0000-4000-8000-0000000006b1","quantity":2,"product_price_snapshot":10,"product_title_snapshot":"T","variant_title_snapshot":"T","sku_snapshot":"RETRY-1","line_total":20}]'::jsonb
)$$, '23505', null, 'the retry with the same order id is refused by orders_pkey');
reset role;
select is((select available_quantity from public.product_variant_availability where variant_id = '00000000-0000-4000-8000-0000000006b1'), 3::numeric,
  'stock was held once');

select * from finish();
rollback;
