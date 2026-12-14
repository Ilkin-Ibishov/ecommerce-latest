-- Stock audit AR-18: stock functions refuse another store's rows before reading or locking them,
-- and store_api can no longer call the repair functions.
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

-- Store B with one variant, a draft receipt and a reservation; the caller is store A.
insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000007e0', 'pgtap-asserts-b');
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000000007a1', 'asserts-a@example.invalid', '{}'::jsonb),
  ('00000000-0000-4000-8000-0000000007a2', 'asserts-b@example.invalid', '{"store_id":"00000000-0000-4000-8000-0000000007e0"}'::jsonb);
insert into public.products (id, slug, price, store_id)
values ('00000000-0000-4000-8000-0000000007b0', 'pgtap-asserts-b', 10, '00000000-0000-4000-8000-0000000007e0');
insert into public.product_variants (id, product_id, price, is_default, store_id)
values ('00000000-0000-4000-8000-0000000007b1', '00000000-0000-4000-8000-0000000007b0', 10, true, '00000000-0000-4000-8000-0000000007e0');
insert into public.goods_receipts (id, receipt_number, status, created_by, store_id)
values ('00000000-0000-4000-8000-0000000007c1', 'GR-ASSERT-B', 'draft', '00000000-0000-4000-8000-0000000007a2', '00000000-0000-4000-8000-0000000007e0');

set local role store_api;
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';

-- S4: an online order's lines are checked by place_order (decrement_order_stock is gone).
select throws_ok(
  $$select public.place_order('00000000-0000-4000-8000-0000000007d1', '00000000-0000-4000-8000-0000000007a1', 'A', '000',
    'x', 10, 0, 10, '[{"product_id":"00000000-0000-4000-8000-0000000007b0","variant_id":"00000000-0000-4000-8000-0000000007b1",
    "quantity":1,"product_price_snapshot":10,"product_title_snapshot":"B","line_total":10}]'::jsonb)$$,
  '42501', 'row belongs to another store', 'an order line with another store''s variant is refused');
select throws_ok(
  $$select public.place_order('00000000-0000-4000-8000-0000000007d1', '00000000-0000-4000-8000-0000000007a1', 'A', '000',
    'x', 10, 0, 10, '[{"product_id":"00000000-0000-4000-8000-0000000007b0","variant_id":"00000000-0000-4000-8000-0000000007b0",
    "quantity":1,"product_price_snapshot":10,"product_title_snapshot":"B","line_total":10}]'::jsonb)$$,
  '42501', 'row belongs to another store', 'an order line with another store''s product is refused');
select throws_ok(
  $$select public.create_reservation('00000000-0000-4000-8000-0000000007b1'::uuid, 1, 'Aysel', '+994501234567', 10, 0,
    'deposit', null, null, '00000000-0000-4000-8000-0000000007a1'::uuid, 'RES-ASSERT-1')$$,
  '42501', 'row belongs to another store', 'a reservation on another store''s variant is refused');
select throws_ok(
  $$select public.post_goods_receipt('00000000-0000-4000-8000-0000000007c1', '00000000-0000-4000-8000-0000000007a1')$$,
  '42501', 'row belongs to another store', 'posting another store''s receipt is refused');
reset role;
reset request.jwt.claims;

select ok(not has_function_privilege('store_api', 'public.rebuild_on_hand(uuid)', 'execute'),
  'store_api cannot call rebuild_on_hand');
select ok(not has_function_privilege('store_api', 'public.recompute_variant_cost(uuid, timestamp with time zone)', 'execute'),
  'store_api cannot call recompute_variant_cost');
select is((select status from public.goods_receipts where id = '00000000-0000-4000-8000-0000000007c1'), 'draft',
  'the other store''s receipt is untouched');

select * from finish();
rollback;
