-- Issue #753: verify get_low_stock_signals and get_reorder_suggestions include active and hidden products
-- while excluding archived products and archived variants, and preserve store_api ownership and explicit
-- current_store_id() tenant isolation.
-- Follows report_rpcs_store_filter.test.sql: temporarily switches function ownership to postgres inside this
-- rolled-back transaction to prove tenant isolation comes from the SQL bodies themselves (not only RLS).
-- Hex UUID prefix: 00000000-0000-4000-8000-000000753...; every row and DDL change is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000007530b0', 'pgtap-753-b');
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000007530a1', 'p753-a@example.invalid', '{}'::jsonb),
  ('00000000-0000-4000-8000-0000007530b1', 'p753-b@example.invalid', '{"store_id":"00000000-0000-4000-8000-0000007530b0"}'::jsonb);

select is(
  (select count(*)::int from pg_proc p
   where p.oid in (
     'public.get_low_stock_signals(text,text)'::regprocedure,
     'public.get_reorder_suggestions(integer,integer,integer)'::regprocedure
   ) and pg_get_userbyid(p.proowner)::text = 'store_api'),
  2,
  'get_low_stock_signals and get_reorder_suggestions remain owned by store_api');

-- Store A active/hidden/archived products + Store B active/archived products.
insert into public.products (id, store_id, slug, price, stock, status) values
  ('00000000-0000-4000-8000-0000007531a1', '00000000-0000-4000-8000-000000000001', 'p753-a-active', 10, 2, 'active'),
  ('00000000-0000-4000-8000-0000007531a2', '00000000-0000-4000-8000-000000000001', 'p753-a-hidden', 10, 2, 'hidden'),
  ('00000000-0000-4000-8000-0000007531a3', '00000000-0000-4000-8000-000000000001', 'p753-a-archived', 10, 2, 'archived'),
  ('00000000-0000-4000-8000-0000007531b1', '00000000-0000-4000-8000-0000007530b0', 'p753-b-active', 10, 2, 'active'),
  ('00000000-0000-4000-8000-0000007531b2', '00000000-0000-4000-8000-0000007530b0', 'p753-b-archived', 10, 2, 'archived');

insert into public.product_translations (store_id, product_id, lang_code, title) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007531a1', 'az', '753 A Active'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007531a2', 'az', '753 A Hidden'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007531a3', 'az', '753 A Archived'),
  ('00000000-0000-4000-8000-0000007530b0', '00000000-0000-4000-8000-0000007531b1', 'az', '753 B Active'),
  ('00000000-0000-4000-8000-0000007530b0', '00000000-0000-4000-8000-0000007531b2', 'az', '753 B Archived');

insert into public.product_variants (id, store_id, product_id, sku, price, is_default, track_stock, low_stock_threshold, archived_at) values
  ('00000000-0000-4000-8000-0000007532a1', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007531a1', 'P753-A-ACT', 10, true, true, 10, null),
  ('00000000-0000-4000-8000-0000007532a2', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007531a2', 'P753-A-HID', 10, true, true, 10, null),
  ('00000000-0000-4000-8000-0000007532a3', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007531a3', 'P753-A-ARC', 10, true, true, 10, null),
  ('00000000-0000-4000-8000-0000007532a4', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007531a1', 'P753-A-VARC', 10, false, true, 10, now()),
  ('00000000-0000-4000-8000-0000007532b1', '00000000-0000-4000-8000-0000007530b0', '00000000-0000-4000-8000-0000007531b1', 'P753-B-ACT', 10, true, true, 10, null),
  ('00000000-0000-4000-8000-0000007532b2', '00000000-0000-4000-8000-0000007530b0', '00000000-0000-4000-8000-0000007531b2', 'P753-B-ARC', 10, true, true, 10, null);

select public.set_opening_cost(v, 5) from unnest(array[
  '00000000-0000-4000-8000-0000007532a1',
  '00000000-0000-4000-8000-0000007532a2',
  '00000000-0000-4000-8000-0000007532a3',
  '00000000-0000-4000-8000-0000007532a4',
  '00000000-0000-4000-8000-0000007532b1',
  '00000000-0000-4000-8000-0000007532b2'
]::uuid[]) v;

-- Give every variant stock + recent sales so all would appear in reorder if archived were ignored.
insert into public.stock_movements (store_id, variant_id, quantity_delta, reason, reference_type, reference_id, posting_date, actor_id) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007532a1', 5, 'manual_adjustment', 'manual', 'r-a1', now() - interval '5 days', '00000000-0000-4000-8000-0000007530a1'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007532a2', 5, 'manual_adjustment', 'manual', 'r-a2', now() - interval '5 days', '00000000-0000-4000-8000-0000007530a1'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007532a3', 5, 'manual_adjustment', 'manual', 'r-a3', now() - interval '5 days', '00000000-0000-4000-8000-0000007530a1'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007532a4', 5, 'manual_adjustment', 'manual', 'r-a4', now() - interval '5 days', '00000000-0000-4000-8000-0000007530a1'),
  ('00000000-0000-4000-8000-0000007530b0', '00000000-0000-4000-8000-0000007532b1', 5, 'manual_adjustment', 'manual', 'r-b1', now() - interval '5 days', '00000000-0000-4000-8000-0000007530b1'),
  ('00000000-0000-4000-8000-0000007530b0', '00000000-0000-4000-8000-0000007532b2', 5, 'manual_adjustment', 'manual', 'r-b2', now() - interval '5 days', '00000000-0000-4000-8000-0000007530b1'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007532a1', -3, 'counter_sale', 'counter_sale', 's-a1', now() - interval '2 days', '00000000-0000-4000-8000-0000007530a1'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007532a2', -3, 'counter_sale', 'counter_sale', 's-a2', now() - interval '2 days', '00000000-0000-4000-8000-0000007530a1'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007532a3', -3, 'counter_sale', 'counter_sale', 's-a3', now() - interval '2 days', '00000000-0000-4000-8000-0000007530a1'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007532a4', -3, 'counter_sale', 'counter_sale', 's-a4', now() - interval '2 days', '00000000-0000-4000-8000-0000007530a1'),
  ('00000000-0000-4000-8000-0000007530b0', '00000000-0000-4000-8000-0000007532b1', -3, 'counter_sale', 'counter_sale', 's-b1', now() - interval '2 days', '00000000-0000-4000-8000-0000007530b1'),
  ('00000000-0000-4000-8000-0000007530b0', '00000000-0000-4000-8000-0000007532b2', -3, 'counter_sale', 'counter_sale', 's-b2', now() - interval '2 days', '00000000-0000-4000-8000-0000007530b1');

-- Temporarily switch owner to postgres (bypasses RLS) to prove SQL bodies enforce isolation and status filtering.
alter function public.get_low_stock_signals(text,text) owner to postgres;
alter function public.get_reorder_suggestions(integer,integer,integer) owner to postgres;

set local request.jwt.claims = '{"role":"service_role"}';
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-000000000001"}';

select is(
  (select array_agg(variant_id order by variant_id) from public.get_low_stock_signals()
   where variant_id in (
     '00000000-0000-4000-8000-0000007532a1',
     '00000000-0000-4000-8000-0000007532a2',
     '00000000-0000-4000-8000-0000007532a3',
     '00000000-0000-4000-8000-0000007532a4',
     '00000000-0000-4000-8000-0000007532b1'
   )),
  array['00000000-0000-4000-8000-0000007532a1','00000000-0000-4000-8000-0000007532a2']::uuid[],
  'get_low_stock_signals (no RLS): store A includes active & hidden products, excludes archived product/variant & store B');

select is(
  (select array_agg(variant_id order by variant_id) from public.get_reorder_suggestions(28,1000,1)
   where variant_id in (
     '00000000-0000-4000-8000-0000007532a1',
     '00000000-0000-4000-8000-0000007532a2',
     '00000000-0000-4000-8000-0000007532a3',
     '00000000-0000-4000-8000-0000007532a4',
     '00000000-0000-4000-8000-0000007532b1'
   )),
  array['00000000-0000-4000-8000-0000007532a1','00000000-0000-4000-8000-0000007532a2']::uuid[],
  'get_reorder_suggestions (no RLS): store A includes active & hidden products, excludes archived product/variant & store B');

-- Search filter matches active + hidden and excludes archived.
select is(
  (select count(*)::int from public.get_low_stock_signals('753 A', null)),
  2,
  'get_low_stock_signals search matches active & hidden products and excludes archived');

-- Store B context.
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-0000007530b0"}';
select is(
  (select array_agg(variant_id order by variant_id) from public.get_low_stock_signals()),
  array['00000000-0000-4000-8000-0000007532b1']::uuid[],
  'get_low_stock_signals (no RLS): store B sees only its non-archived product');
select is(
  (select array_agg(variant_id order by variant_id) from public.get_reorder_suggestions(28,1000,1)),
  array['00000000-0000-4000-8000-0000007532b1']::uuid[],
  'get_reorder_suggestions (no RLS): store B sees only its non-archived product');

-- No store context: fail closed with 0 rows.
reset request.jwt.claims;
reset request.headers;
select is((select count(*)::int from public.get_low_stock_signals()), 0, 'get_low_stock_signals (no RLS): 0 rows with no store context');
select is((select count(*)::int from public.get_reorder_suggestions(28,1000,1)), 0, 'get_reorder_suggestions (no RLS): 0 rows with no store context');

-- Restore store_api ownership and verify store_api JWT execution.
grant create on schema public to store_api;
alter function public.get_low_stock_signals(text,text) owner to store_api;
alter function public.get_reorder_suggestions(integer,integer,integer) owner to store_api;
revoke create on schema public from store_api;

set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-0000007530b0"}';
select is(
  (select array_agg(variant_id order by variant_id) from public.get_low_stock_signals()),
  array['00000000-0000-4000-8000-0000007532b1']::uuid[],
  'get_low_stock_signals (store_api JWT): store B sees only its non-archived product');
select is(
  (select array_agg(variant_id order by variant_id) from public.get_reorder_suggestions(28,1000,1)),
  array['00000000-0000-4000-8000-0000007532b1']::uuid[],
  'get_reorder_suggestions (store_api JWT): store B sees only its non-archived product');

set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';
select is(
  (select count(*)::int from public.get_low_stock_signals()
   where variant_id in (
     '00000000-0000-4000-8000-0000007532a3',
     '00000000-0000-4000-8000-0000007532a4',
     '00000000-0000-4000-8000-0000007532b1',
     '00000000-0000-4000-8000-0000007532b2'
   )),
  0,
  'get_low_stock_signals (store_api JWT): store A excludes archived product/variant and store B');
select is(
  (select count(*)::int from public.get_reorder_suggestions(28,1000,1)
   where variant_id in (
     '00000000-0000-4000-8000-0000007532a3',
     '00000000-0000-4000-8000-0000007532a4',
     '00000000-0000-4000-8000-0000007532b1',
     '00000000-0000-4000-8000-0000007532b2'
   )),
  0,
  'get_reorder_suggestions (store_api JWT): store A excludes archived product/variant and store B');

select * from finish();
rollback;
