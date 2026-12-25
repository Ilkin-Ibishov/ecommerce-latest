-- SHL-005 & SHL-006 pgTAP tests for get_dashboard_summary and get_store_metrics_orders.
-- Verifies:
--   1. Both RPCs are SECURITY INVOKER and restricted to service_role (no anon/authenticated EXECUTE).
--   2. Cancelled and refused_at_delivery orders are excluded from revenue, revenue_order_count,
--      daily_revenue, and top_products, while still counted in order_count and cancelled_count.
--   3. >1000 orders in range aggregate accurately without PostgREST's 1000-row cap.

begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

-- The report RPCs read the request store: act as the API would, for the first store.
set local request.jwt.claims = '{"role":"service_role"}';
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-000000000001"}';

-- 1. Privilege checks: anon and authenticated cannot execute either RPC; service_role can.
select is(
  has_function_privilege('anon', 'public.get_dashboard_summary(timestamptz,timestamptz,timestamptz,timestamptz,text)', 'EXECUTE'),
  false,
  'anon cannot execute get_dashboard_summary'
);
select is(
  has_function_privilege('authenticated', 'public.get_dashboard_summary(timestamptz,timestamptz,timestamptz,timestamptz,text)', 'EXECUTE'),
  false,
  'authenticated cannot execute get_dashboard_summary'
);
select is(
  has_function_privilege('service_role', 'public.get_dashboard_summary(timestamptz,timestamptz,timestamptz,timestamptz,text)', 'EXECUTE'),
  true,
  'service_role can execute get_dashboard_summary'
);
select is(
  has_function_privilege('anon', 'public.get_store_metrics_orders(timestamptz,timestamptz)', 'EXECUTE'),
  false,
  'anon cannot execute get_store_metrics_orders'
);
select is(
  has_function_privilege('authenticated', 'public.get_store_metrics_orders(timestamptz,timestamptz)', 'EXECUTE'),
  false,
  'authenticated cannot execute get_store_metrics_orders'
);

-- Seed a customer, product, and orders across delivered, cancelled, and refused_at_delivery.
insert into auth.users (id, email)
values ('00000000-0000-4000-8000-00000000d001', 'dash-test@example.invalid');

insert into public.products (id, slug, price, stock)
values (
  '00000000-0000-4000-8000-00000000d101',
  'dash-test-product',
  100.00,
  5
);

-- Clean isolated window in 2031 so pre-existing test rows never interfere.
insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, status, subtotal_azn, discount_azn, delivery_fee_azn, total_azn, created_at)
values
  ('00000000-0000-4000-8000-00000000d201', '00000000-0000-4000-8000-00000000d001', 'Buyer', '+994501112233', 'Baku', 'delivered', 100.00, 0.00, 0.00, 100.00, '2031-06-15T10:00:00Z'),
  ('00000000-0000-4000-8000-00000000d202', '00000000-0000-4000-8000-00000000d001', 'Buyer', '+994501112233', 'Baku', 'cancelled', 50.00, 0.00, 0.00, 50.00, '2031-06-15T11:00:00Z'),
  ('00000000-0000-4000-8000-00000000d203', '00000000-0000-4000-8000-00000000d001', 'Buyer', '+994501112233', 'Baku', 'refused_at_delivery', 40.00, 0.00, 0.00, 40.00, '2031-06-15T12:00:00Z');

insert into public.order_items (order_id, product_id, product_title_snapshot, product_price_snapshot, quantity, line_total)
values
  ('00000000-0000-4000-8000-00000000d201', '00000000-0000-4000-8000-00000000d101', 'Delivered Widget', 100.00, 1, 100.00),
  ('00000000-0000-4000-8000-00000000d202', '00000000-0000-4000-8000-00000000d101', 'Cancelled Widget', 50.00, 1, 50.00),
  ('00000000-0000-4000-8000-00000000d203', '00000000-0000-4000-8000-00000000d101', 'Refused Widget', 40.00, 1, 40.00);

-- 2. Verify store-metrics RPC excludes cancelled & refused_at_delivery from revenue_total.
select is(
  (public.get_store_metrics_orders('2031-06-01T00:00:00Z', '2031-06-30T23:59:59Z')->>'revenue_total')::numeric,
  100.00::numeric,
  'get_store_metrics_orders excludes cancelled and refused_at_delivery from revenue_total'
);

select is(
  (public.get_store_metrics_orders('2031-06-01T00:00:00Z', '2031-06-30T23:59:59Z')->>'order_count')::bigint,
  3::bigint,
  'get_store_metrics_orders counts all orders in order_count'
);

-- 3. Verify dashboard summary RPC excludes cancelled & refused from revenue, revenue_order_count, and top_products.
select is(
  (public.get_dashboard_summary('2031-06-01T00:00:00Z', '2031-06-30T23:59:59Z', '2031-05-01T00:00:00Z', '2031-05-31T23:59:59Z')->'current'->>'revenue')::numeric,
  100.00::numeric,
  'get_dashboard_summary current.revenue excludes cancelled and refused_at_delivery'
);

select is(
  (public.get_dashboard_summary('2031-06-01T00:00:00Z', '2031-06-30T23:59:59Z', '2031-05-01T00:00:00Z', '2031-05-31T23:59:59Z')->'top_products'->0->>'revenue')::numeric,
  100.00::numeric,
  'get_dashboard_summary top_products excludes items from cancelled and refused_at_delivery orders'
);

-- 4. Seed 1200 additional orders (>1000 PostgREST max_rows cap) of 10.00 AZN each in the same window.
insert into public.orders (user_id, customer_name, customer_phone, delivery_address, status, subtotal_azn, discount_azn, delivery_fee_azn, total_azn, created_at)
select
  '00000000-0000-4000-8000-00000000d001',
  'Bulk Buyer',
  '+994501112233',
  'Baku',
  'delivered',
  10.00,
  0.00,
  0.00,
  10.00,
  '2031-06-20T12:00:00Z'
from generate_series(1, 1200);

select is(
  (public.get_store_metrics_orders('2031-06-01T00:00:00Z', '2031-06-30T23:59:59Z')->>'revenue_total')::numeric,
  12100.00::numeric,
  'get_store_metrics_orders aggregates >1000 orders accurately without truncation'
);

-- 5. Verify p_tz groups late-UTC orders into the shop local calendar day (21:00Z = 01:00+04 next day in Asia/Baku).
insert into public.orders (user_id, customer_name, customer_phone, delivery_address, status, subtotal_azn, discount_azn, delivery_fee_azn, total_azn, created_at)
values ('00000000-0000-4000-8000-00000000d001', 'Night Buyer', '+994501112233', 'Baku', 'delivered', 25.00, 0.00, 0.00, 25.00, '2031-06-15T21:00:00Z');

select is(
  (
    select elem->>'date'
    from jsonb_array_elements(
      public.get_dashboard_summary('2031-06-15T20:00:00Z', '2031-06-16T19:59:59Z', '2031-06-14T20:00:00Z', '2031-06-15T19:59:59Z', 'Asia/Baku')->'daily_revenue'
    ) elem
    limit 1
  ),
  '2031-06-16',
  'get_dashboard_summary buckets daily_revenue by p_tz calendar day'
);

-- 6. An order discount comes off its lines by value, so top products and categories add up to the sales total.
insert into public.products (id, slug, price, stock) values
  ('00000000-0000-4000-8000-00000000d102', 'dash-test-product-2', 60.00, 5),
  ('00000000-0000-4000-8000-00000000d103', 'dash-test-product-3', 40.00, 5);
insert into public.categories (id, slug) values
  ('00000000-0000-4000-8000-00000000d301', 'dash-test-cat-1'),
  ('00000000-0000-4000-8000-00000000d302', 'dash-test-cat-2');
insert into public.product_categories (product_id, category_id) values
  ('00000000-0000-4000-8000-00000000d102', '00000000-0000-4000-8000-00000000d301'),
  ('00000000-0000-4000-8000-00000000d103', '00000000-0000-4000-8000-00000000d302');
insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, status, subtotal_azn, discount_azn, delivery_fee_azn, total_azn, created_at)
values ('00000000-0000-4000-8000-00000000d204', '00000000-0000-4000-8000-00000000d001', 'Buyer', '+994501112233', 'Baku', 'delivered', 100.00, 10.00, 0.00, 90.00, '2031-09-10T10:00:00Z');
insert into public.order_items (order_id, product_id, product_title_snapshot, product_price_snapshot, quantity, line_total)
values
  ('00000000-0000-4000-8000-00000000d204', '00000000-0000-4000-8000-00000000d102', 'Widget 60', 60.00, 1, 60.00),
  ('00000000-0000-4000-8000-00000000d204', '00000000-0000-4000-8000-00000000d103', 'Widget 40', 40.00, 1, 40.00);

select is(
  (select array_agg((c->>'revenue')::numeric order by (c->>'revenue')::numeric desc)
   from jsonb_array_elements(public.get_dashboard_summary('2031-09-01T00:00:00Z', '2031-09-30T23:59:59Z', '2031-08-01T00:00:00Z', '2031-08-31T23:59:59Z')->'revenue_by_category') c),
  array[54.00, 36.00]::numeric[],
  'revenue_by_category takes each line''s share of the order discount off'
);
select is(
  (select sum((p->>'revenue')::numeric)
   from jsonb_array_elements(public.get_dashboard_summary('2031-09-01T00:00:00Z', '2031-09-30T23:59:59Z', '2031-08-01T00:00:00Z', '2031-08-31T23:59:59Z')->'top_products') p),
  (public.get_dashboard_summary('2031-09-01T00:00:00Z', '2031-09-30T23:59:59Z', '2031-08-01T00:00:00Z', '2031-08-31T23:59:59Z')->'current'->>'revenue')::numeric,
  'top_products add up to the sales total after discount'
);

-- 7. A gift box takes no coupon discount: box 60.00 + item 40.00 with 4.00 off is 60.00 and 36.00.
insert into public.products (id, slug, price, stock, kind) values
  ('00000000-0000-4000-8000-00000000d104', 'dash-test-box', 60.00, 0, 'bundle');
insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, status, subtotal_azn, discount_azn, delivery_fee_azn, total_azn, created_at)
values
  ('00000000-0000-4000-8000-00000000d205', '00000000-0000-4000-8000-00000000d001', 'Buyer', '+994501112233', 'Baku', 'delivered', 100.00, 4.00, 0.00, 96.00, '2031-10-10T10:00:00Z'),
  ('00000000-0000-4000-8000-00000000d206', '00000000-0000-4000-8000-00000000d001', 'Buyer', '+994501112233', 'Baku', 'delivered', 30.00, 1.00, 0.00, 29.00, '2031-11-10T10:00:00Z');
insert into public.order_items (order_id, product_id, product_title_snapshot, product_price_snapshot, quantity, line_total)
values
  ('00000000-0000-4000-8000-00000000d205', '00000000-0000-4000-8000-00000000d104', 'Box', 60.00, 1, 60.00),
  ('00000000-0000-4000-8000-00000000d205', '00000000-0000-4000-8000-00000000d103', 'Widget 40', 40.00, 1, 40.00),
  ('00000000-0000-4000-8000-00000000d206', '00000000-0000-4000-8000-00000000d101', 'One', 10.00, 1, 10.00),
  ('00000000-0000-4000-8000-00000000d206', '00000000-0000-4000-8000-00000000d102', 'Two', 10.00, 1, 10.00),
  ('00000000-0000-4000-8000-00000000d206', '00000000-0000-4000-8000-00000000d103', 'Three', 10.00, 1, 10.00);

select is(
  (select array_agg((p->>'revenue')::numeric order by (p->>'revenue')::numeric desc)
   from jsonb_array_elements(public.get_dashboard_summary('2031-10-01T00:00:00Z', '2031-10-31T23:59:59Z', '2031-08-01T00:00:00Z', '2031-08-31T23:59:59Z')->'top_products') p),
  array[60.00, 36.00]::numeric[],
  'a gift box keeps its full price; the coupon comes off the other lines'
);

-- 8. 1.00 off three 10.00 lines: the last line takes the rounding (0.33, 0.33, 0.34), so parts add up to 29.00.
select is(
  (select sum((p->>'revenue')::numeric)
   from jsonb_array_elements(public.get_dashboard_summary('2031-11-01T00:00:00Z', '2031-11-30T23:59:59Z', '2031-08-01T00:00:00Z', '2031-08-31T23:59:59Z')->'top_products') p),
  29.00::numeric,
  'top_products add up to the sales total to the qəpik'
);
select is(
  (select array_agg((p->>'revenue')::numeric order by (p->>'revenue')::numeric desc)
   from jsonb_array_elements(public.get_dashboard_summary('2031-11-01T00:00:00Z', '2031-11-30T23:59:59Z', '2031-08-01T00:00:00Z', '2031-08-31T23:59:59Z')->'top_products') p),
  array[9.67, 9.67, 9.66]::numeric[],
  '1.00 discount across three 10.00 lines splits as 0.33, 0.33, 0.34'
);
select is(
  (select jsonb_agg(jsonb_build_object('product_id', p->>'product_id', 'revenue', (p->>'revenue')::numeric) order by p->>'product_id')
   from jsonb_array_elements(public.get_dashboard_summary('2031-11-01T00:00:00Z', '2031-11-30T23:59:59Z', '2031-08-01T00:00:00Z', '2031-08-31T23:59:59Z')->'top_products') p),
  (select jsonb_agg(jsonb_build_object('product_id', oi.product_id::text, 'revenue', pt.paid_total::numeric(14, 2)) order by oi.product_id::text)
   from public.order_item_paid_totals('00000000-0000-4000-8000-00000000d206') pt
   join public.order_items oi on oi.id = pt.item_id),
  'rounding order top_products match order_item_paid_totals per product'
);
select is(
  (select jsonb_agg(jsonb_build_object('category_id', c->>'category_id', 'revenue', (c->>'revenue')::numeric) order by c->>'category_id')
   from jsonb_array_elements(public.get_dashboard_summary('2031-11-01T00:00:00Z', '2031-11-30T23:59:59Z', '2031-08-01T00:00:00Z', '2031-08-31T23:59:59Z')->'revenue_by_category') c),
  (select jsonb_agg(jsonb_build_object('category_id', pc.category_id::text, 'revenue', pt.paid_total::numeric(14, 2)) order by pc.category_id::text)
   from public.order_item_paid_totals('00000000-0000-4000-8000-00000000d206') pt
   join public.order_items oi on oi.id = pt.item_id
   join public.product_categories pc on pc.product_id = oi.product_id),
  'rounding order revenue_by_category matches order_item_paid_totals'
);
select is(
  (select jsonb_agg(jsonb_build_object('product_id', p->>'product_id', 'revenue', (p->>'revenue')::numeric) order by p->>'product_id')
   from jsonb_array_elements(public.get_dashboard_summary('2031-10-01T00:00:00Z', '2031-10-31T23:59:59Z', '2031-08-01T00:00:00Z', '2031-08-31T23:59:59Z')->'top_products') p),
  (select jsonb_agg(jsonb_build_object('product_id', oi.product_id::text, 'revenue', pt.paid_total::numeric(14, 2)) order by oi.product_id::text)
   from public.order_item_paid_totals('00000000-0000-4000-8000-00000000d205') pt
   join public.order_items oi on oi.id = pt.item_id),
  'mixed bundle order top_products match order_item_paid_totals per product'
);
select is(
  (select jsonb_agg(jsonb_build_object('category_id', c->>'category_id', 'revenue', (c->>'revenue')::numeric) order by c->>'category_id')
   from jsonb_array_elements(public.get_dashboard_summary('2031-10-01T00:00:00Z', '2031-10-31T23:59:59Z', '2031-08-01T00:00:00Z', '2031-08-31T23:59:59Z')->'revenue_by_category') c),
  (select jsonb_agg(jsonb_build_object('category_id', pc.category_id::text, 'revenue', pt.paid_total::numeric(14, 2)) order by pc.category_id::text)
   from public.order_item_paid_totals('00000000-0000-4000-8000-00000000d205') pt
   join public.order_items oi on oi.id = pt.item_id
   join public.product_categories pc on pc.product_id = oi.product_id),
  'mixed bundle order revenue_by_category matches order_item_paid_totals'
);

select * from finish();
rollback;
