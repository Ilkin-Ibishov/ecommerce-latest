-- #540 F4 (docs/design-notes/rbac-v1.md §9.3, §9.4 step 4, §15.3 item 4; S34, S43): the RLS guard for roles and
-- permissions. No policy in schema public names a user role in a way a custom role cannot follow ('staff' or
-- ARRAY['admin', ...]); owner-only is_admin() / role = 'admin' policies stay and are not matched. Every permission
-- policy uses the once-per-statement (SELECT public.has_my_permission(...)) form and is TO authenticated, because
-- anon cannot execute has_my_permission. Browsers cannot change product prices: authenticated has no UPDATE on
-- product_variants and the old staff price trigger is gone. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

-- 1. The guard (§9.4 step 4). The allowlist is empty: any match fails.
select is(
  (select coalesce(array_agg(p.tablename || '.' || p.policyname order by p.tablename, p.policyname), '{}')
   from pg_policies p
   where p.schemaname = 'public'
     and (coalesce(p.qual, '') like '%''staff''%' or coalesce(p.with_check, '') like '%''staff''%'
          or coalesce(p.qual, '') like '%ARRAY[''admin''%' or coalesce(p.with_check, '') like '%ARRAY[''admin''%')),
  '{}'::text[], 'no policy in public names ''staff'' or ARRAY[''admin'', ...]');

-- 2. Every call of has_my_permission in a policy is a scalar subquery (initplan, evaluated once per statement).
select is(
  (select coalesce(array_agg(p.tablename || '.' || p.policyname order by p.tablename, p.policyname), '{}')
   from pg_policies p
   where p.schemaname = 'public'
     and (regexp_count(coalesce(p.qual, '') || ' ' || coalesce(p.with_check, ''), 'has_my_permission\(')
          <> regexp_count(coalesce(p.qual, '') || ' ' || coalesce(p.with_check, ''),
                          'SELECT (public\.)?has_my_permission\('))),
  '{}'::text[], 'every has_my_permission call in a policy is wrapped in (SELECT ...)');

-- 3. A policy that calls has_my_permission applies to authenticated only (anon would get 42501 on every read).
select is(
  (select coalesce(array_agg(p.tablename || '.' || p.policyname order by p.tablename, p.policyname), '{}')
   from pg_policies p
   where p.schemaname = 'public'
     and (coalesce(p.qual, '') || coalesce(p.with_check, '')) like '%has_my_permission(%'
     and p.roles <> '{authenticated}'::name[]),
  '{}'::text[], 'every permission policy is TO authenticated');

-- 4. The 19 permission read policies of F4 exist, each on its key(s) (Appendix C).
select is(
  (select coalesce(array_agg(e.t || '.' || e.p order by e.t, e.p), '{}')
   from (values
     ('categories', 'Categories: team read', 'products.view'),
     ('categories', 'Categories: team read', 'stock.view'),
     ('customer_returns', 'CustomerReturns: team read', 'refunds.approve'),
     ('delivery_method_cities', 'DeliveryMethodCities: team read', 'counter.view'),
     ('delivery_methods', 'DeliveryMethods: team read', 'orders.view'),
     ('goods_receipt_lines', 'ReceiptLines: team read', 'stock.view'),
     ('goods_receipts', 'GoodsReceipts: team read', 'stock.view'),
     ('order_address_changes', 'OrderAddressChanges: team read', 'orders.view'),
     ('order_calls', 'OrderCalls: team read', 'orders.view'),
     ('order_items', 'OrderItems: team read', 'orders.view'),
     ('order_status_history', 'OrderStatusHistory: team read', 'orders.view'),
     ('order_transfers', 'OrderTransfers: team read', 'orders.view'),
     ('orders', 'Orders: team read', 'orders.view'),
     ('reservations', 'Reservations: team read', 'counter.view'),
     ('stock_movements', 'Movements: team read', 'stock.view'),
     ('stocktake_lines', 'StocktakeLines: team read', 'stock.view'),
     ('stocktakes', 'Stocktakes: team read', 'stock.view'),
     ('suppliers', 'Suppliers: team read', 'stock.view'),
     ('variant_barcodes', 'variant_barcodes: team read', 'products.view')
   ) as e(t, p, k)
   where not exists (select 1 from pg_policies p
                     where p.schemaname = 'public' and p.tablename = e.t and p.policyname = e.p
                       and p.cmd = 'SELECT' and p.qual like '%has_my_permission(''' || e.k || '''%')),
  '{}'::text[], 'each F4 team read policy exists on its permission key');

-- 5-6. No browser role may change a price (§9.3): no UPDATE on product_variants, no INSERT/DELETE either.
select ok(not has_table_privilege('authenticated', 'public.product_variants', 'UPDATE')
  and not has_any_column_privilege('authenticated', 'public.product_variants', 'UPDATE'),
  'authenticated has no UPDATE on product_variants');
select ok(not has_table_privilege('anon', 'public.product_variants', 'UPDATE')
  and not has_any_column_privilege('anon', 'public.product_variants', 'UPDATE'),
  'anon has no UPDATE on product_variants');

-- 7-8. The staff price trigger and its function are gone (§9.3, Y2).
select hasnt_trigger('public', 'product_variants', 'product_variants_guard_price',
  'trigger product_variants_guard_price is dropped');
select hasnt_function('public', 'trg_guard_staff_price_update', 'function trg_guard_staff_price_update is dropped');

-- 9-10. The storefront still reads visible categories as anon (the permission checks sit in a TO authenticated
--       policy, not in "Categories: public read"), and does not see hidden ones.
insert into public.categories (id, slug, is_active) values
  ('00000000-0000-4000-8000-000005400c01', 'k540-visible', true),
  ('00000000-0000-4000-8000-000005400c02', 'k540-hidden', false);
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-000000000001"}';
select lives_ok($$select count(*) from public.categories$$, 'anon reads categories without a permission error');
select set_config('k540.anon_cats', (select string_agg(slug, ',' order by slug) from public.categories
  where slug like 'k540-%'), true);
reset role;
reset request.jwt.claims;
reset request.headers;
select is(current_setting('k540.anon_cats'), 'k540-visible', 'anon sees the visible category only');

select * from finish();
rollback;
