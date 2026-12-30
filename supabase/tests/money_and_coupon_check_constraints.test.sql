-- pgTAP tests for issue #248 (gh-248): CHECK constraints on orders, order_items, and coupons.
-- Verifies both valid boundary rows and rejected invalid rows, plus pg_constraint validation.
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000024801', 'chk248-cust@example.invalid');

-- 1. All 10 constraints exist in public and are validated.
select is(
  (select count(*)::int from pg_constraint
   where connamespace = 'public'::regnamespace
     and convalidated
     and conname in (
       'chk_orders_subtotal_azn_non_negative',
       'chk_orders_discount_azn_non_negative',
       'chk_orders_total_azn_non_negative',
       'chk_order_items_price_snapshot_non_negative',
       'chk_order_items_line_total_non_negative',
       'chk_coupons_percentage_max',
       'chk_coupons_max_uses_positive',
       'chk_coupons_max_uses_per_user_positive',
       'chk_coupons_used_count_non_negative',
       'chk_coupons_date_window'
     )),
  10,
  'all 10 money and coupon CHECK constraints exist and are validated'
);

-- 2-6. orders: subtotal_azn, discount_azn, total_azn >= 0.
-- Note: trg_orders_compute_total sets total_azn = subtotal_azn - discount_azn + coalesce(delivery_fee_azn, 0).
select lives_ok(
  $$insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, discount_azn, delivery_fee_azn, total_azn)
    values ('00000000-0000-4000-8000-000000024811', '00000000-0000-4000-8000-000000024801', 'Buyer', '+994501112233', 'Baku', 0, 0, 0, 0)$$,
  'orders accepts zero subtotal, discount, delivery fee, and total'
);

select lives_ok(
  $$insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, discount_azn, delivery_fee_azn, total_azn)
    values ('00000000-0000-4000-8000-000000024812', '00000000-0000-4000-8000-000000024801', 'Buyer', '+994501112233', 'Baku', 50, 10, 5, 45)$$,
  'orders accepts positive discounted order'
);

select throws_like(
  $$insert into public.orders (user_id, customer_name, customer_phone, delivery_address, subtotal_azn, discount_azn, delivery_fee_azn, total_azn)
    values ('00000000-0000-4000-8000-000000024801', 'Buyer', '+994501112233', 'Baku', -5, 0, 5, 0)$$,
  '%chk_orders_subtotal_azn_non_negative%',
  'orders rejects negative subtotal_azn'
);

select throws_like(
  $$insert into public.orders (user_id, customer_name, customer_phone, delivery_address, subtotal_azn, discount_azn, delivery_fee_azn, total_azn)
    values ('00000000-0000-4000-8000-000000024801', 'Buyer', '+994501112233', 'Baku', 10, -1, 0, 11)$$,
  '%chk_orders_discount_azn_non_negative%',
  'orders rejects negative discount_azn'
);

select throws_like(
  $$insert into public.orders (user_id, customer_name, customer_phone, delivery_address, subtotal_azn, discount_azn, delivery_fee_azn, total_azn)
    values ('00000000-0000-4000-8000-000000024801', 'Buyer', '+994501112233', 'Baku', 10, 15, 0, 0)$$,
  '%chk_orders_total_azn_non_negative%',
  'orders rejects computed negative total_azn'
);

-- 7-10. order_items: product_price_snapshot, line_total >= 0.
select lives_ok(
  $$insert into public.order_items (order_id, product_title_snapshot, product_price_snapshot, quantity, line_total)
    values ('00000000-0000-4000-8000-000000024811', 'Free Item', 0, 1, 0)$$,
  'order_items accepts zero price snapshot and zero line total'
);

select lives_ok(
  $$insert into public.order_items (order_id, product_title_snapshot, product_price_snapshot, quantity, line_total)
    values ('00000000-0000-4000-8000-000000024812', 'Paid Item', 12.50, 2, 25.00)$$,
  'order_items accepts positive price snapshot and line total'
);

select throws_like(
  $$insert into public.order_items (order_id, product_title_snapshot, product_price_snapshot, quantity, line_total)
    values ('00000000-0000-4000-8000-000000024811', 'Bad Price', -0.01, 1, 0)$$,
  '%chk_order_items_price_snapshot_non_negative%',
  'order_items rejects negative product_price_snapshot'
);

select throws_like(
  $$insert into public.order_items (order_id, product_title_snapshot, product_price_snapshot, quantity, line_total)
    values ('00000000-0000-4000-8000-000000024811', 'Bad Total', 10, 1, -0.01)$$,
  '%chk_order_items_line_total_non_negative%',
  'order_items rejects negative line_total'
);

-- 11-14. coupons: percentage discount_value <= 100.
select lives_ok(
  $$insert into public.coupons (code, discount_type, discount_value)
    values ('CHK248-PCT100', 'percentage', 100)$$,
  'coupons accepts percentage discount_value of 100'
);

select lives_ok(
  $$insert into public.coupons (code, discount_type, discount_value)
    values ('CHK248-FIX250', 'fixed', 250)$$,
  'coupons accepts fixed discount_value above 100'
);

select throws_like(
  $$insert into public.coupons (code, discount_type, discount_value)
    values ('CHK248-PCT101', 'percentage', 100.01)$$,
  '%chk_coupons_percentage_max%',
  'coupons rejects percentage discount_value above 100'
);

select throws_like(
  $$update public.coupons set discount_type = 'percentage' where code = 'CHK248-FIX250'$$,
  '%chk_coupons_percentage_max%',
  'coupons rejects switching fixed coupon above 100 to percentage'
);

-- 15-21. coupons: max_uses > 0, max_uses_per_user > 0 (when set), used_count >= 0.
select lives_ok(
  $$insert into public.coupons (code, discount_type, discount_value, max_uses, max_uses_per_user, used_count)
    values ('CHK248-UNLIM', 'fixed', 5, null, null, 0)$$,
  'coupons accepts null usage limits and zero used_count'
);

select lives_ok(
  $$insert into public.coupons (code, discount_type, discount_value, max_uses, max_uses_per_user, used_count)
    values ('CHK248-CAPPED', 'fixed', 5, 2, 1, 5)$$,
  'coupons accepts used_count above max_uses when admin lowers the cap'
);

select throws_like(
  $$insert into public.coupons (code, discount_type, discount_value, max_uses)
    values ('CHK248-MAX0', 'fixed', 5, 0)$$,
  '%chk_coupons_max_uses_positive%',
  'coupons rejects max_uses of 0'
);

select throws_like(
  $$insert into public.coupons (code, discount_type, discount_value, max_uses)
    values ('CHK248-MAXN', 'fixed', 5, -1)$$,
  '%chk_coupons_max_uses_positive%',
  'coupons rejects negative max_uses'
);

select throws_like(
  $$insert into public.coupons (code, discount_type, discount_value, max_uses_per_user)
    values ('CHK248-USR0', 'fixed', 5, 0)$$,
  '%chk_coupons_max_uses_per_user_positive%',
  'coupons rejects max_uses_per_user of 0'
);

select throws_like(
  $$insert into public.coupons (code, discount_type, discount_value, max_uses_per_user)
    values ('CHK248-USRN', 'fixed', 5, -2)$$,
  '%chk_coupons_max_uses_per_user_positive%',
  'coupons rejects negative max_uses_per_user'
);

select throws_like(
  $$insert into public.coupons (code, discount_type, discount_value, used_count)
    values ('CHK248-USEDN', 'fixed', 5, -1)$$,
  '%chk_coupons_used_count_non_negative%',
  'coupons rejects negative used_count'
);

-- 22-26. coupons: expires_at > starts_at when both are non-null.
select lives_ok(
  $$insert into public.coupons (code, discount_type, discount_value, starts_at, expires_at)
    values ('CHK248-STARTONLY', 'fixed', 5, '2026-01-01T00:00:00Z', null)$$,
  'coupons accepts starts_at with null expires_at'
);

select lives_ok(
  $$insert into public.coupons (code, discount_type, discount_value, starts_at, expires_at)
    values ('CHK248-ENDONLY', 'fixed', 5, null, '2026-01-02T00:00:00Z')$$,
  'coupons accepts null starts_at with expires_at'
);

select lives_ok(
  $$insert into public.coupons (code, discount_type, discount_value, starts_at, expires_at)
    values ('CHK248-WINDOW', 'fixed', 5, '2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z')$$,
  'coupons accepts expires_at after starts_at'
);

select throws_like(
  $$insert into public.coupons (code, discount_type, discount_value, starts_at, expires_at)
    values ('CHK248-SAME', 'fixed', 5, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')$$,
  '%chk_coupons_date_window%',
  'coupons rejects expires_at equal to starts_at'
);

select throws_like(
  $$insert into public.coupons (code, discount_type, discount_value, starts_at, expires_at)
    values ('CHK248-REV', 'fixed', 5, '2026-01-02T00:00:00Z', '2026-01-01T00:00:00Z')$$,
  '%chk_coupons_date_window%',
  'coupons rejects expires_at before starts_at'
);

select * from finish();
rollback;
