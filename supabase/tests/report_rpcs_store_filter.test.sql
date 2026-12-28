-- Issue #738 (DB-01 & DB-05): verify explicit current_store_id() filtering and two-store isolation
-- across admin_reorder_brands and all six reporting RPCs, plus fail-closed behavior with no store context.
-- To prove DB-01 isolation comes from the SQL bodies themselves (not only store_api_scope RLS), the test
-- asserts proowner = 'store_api', then temporarily switches the six report RPCs to postgres inside this
-- rolled-back transaction before running the isolation and no-context checks, and restores ownership.
-- Hex UUID prefix: 00000000-0000-4000-8000-000000738...; every row and DDL change is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000007380b0', 'pgtap-738-b');
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000007380a1', 'p738-a@example.invalid', '{}'::jsonb),
  ('00000000-0000-4000-8000-0000007380b1', 'p738-b@example.invalid', '{"store_id":"00000000-0000-4000-8000-0000007380b0"}'::jsonb);

-- DB-05: brands in both stores.
insert into public.brand_entries (id, store_id, name, logo_url, sort_order) values
  ('00000000-0000-4000-8000-0000007381a1', '00000000-0000-4000-8000-000000000001', '738-A1', 'https://example.invalid/a1.png', 0),
  ('00000000-0000-4000-8000-0000007381a2', '00000000-0000-4000-8000-000000000001', '738-A2', 'https://example.invalid/a2.png', 1),
  ('00000000-0000-4000-8000-0000007381b1', '00000000-0000-4000-8000-0000007380b0', '738-B1', 'https://example.invalid/b1.png', 0),
  ('00000000-0000-4000-8000-0000007381b2', '00000000-0000-4000-8000-0000007380b0', '738-B2', 'https://example.invalid/b2.png', 1);

set local request.jwt.claims = '{"role":"service_role"}';
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-0000007380b0"}';
select lives_ok(
  $$select public.admin_reorder_brands(array['00000000-0000-4000-8000-0000007381b2','00000000-0000-4000-8000-0000007381b1']::uuid[])$$,
  'DB-05: store B reorders only its own brands while store A also has brands');
select throws_ok(
  $$select public.admin_reorder_brands(array['00000000-0000-4000-8000-0000007381b1','00000000-0000-4000-8000-0000007381a1']::uuid[])$$,
  '42501', null,
  'DB-05: service_role with x-store-id refuses another store''s brand ID (assert_rows_in_store)');
select throws_ok(
  $$select public.admin_reorder_brands(array['00000000-0000-4000-8000-0000007381b1']::uuid[])$$,
  'ST018', null,
  'DB-05: incomplete own-store brand list raises ST018');

set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-0000007380b0"}';
select throws_ok(
  $$select public.admin_reorder_brands(array['00000000-0000-4000-8000-0000007381b1','00000000-0000-4000-8000-0000007381a1']::uuid[])$$,
  '42501', null,
  'DB-05: store_api refuses another store''s brand ID');

reset request.jwt.claims;
reset request.headers;
select throws_ok(
  $$select public.admin_reorder_brands(array['00000000-0000-4000-8000-0000007381a1','00000000-0000-4000-8000-0000007381a2']::uuid[])$$,
  'ST018', null,
  'DB-05: admin_reorder_brands fails closed with no store context');
select is((select sort_order from public.brand_entries where id = '00000000-0000-4000-8000-0000007381a1'), 0, 'DB-05: store A brand order untouched');
select is((select sort_order from public.brand_entries where id = '00000000-0000-4000-8000-0000007381b2'), 0, 'DB-05: store B brand order updated');

-- Confirm all six report RPCs remain owned by store_api.
select is(
  (select count(*)::int from pg_proc p
   where p.oid in (
     'public.get_dashboard_summary(timestamptz,timestamptz,timestamptz,timestamptz,text)'::regprocedure,
     'public.get_store_metrics_orders(timestamptz,timestamptz)'::regprocedure,
     'public.get_loss_report(date,date)'::regprocedure,
     'public.get_dead_stock_signals(integer)'::regprocedure,
     'public.get_margin_report(timestamptz,timestamptz,uuid)'::regprocedure,
     'public.get_reorder_suggestions(integer,integer,integer)'::regprocedure
   ) and pg_get_userbyid(p.proowner)::text = 'store_api'),
  6, 'DB-01: all six report RPCs are owned by store_api');

-- DB-01: seed distinct catalog, translations, barcodes, stock, voided sales, non-tracked services, and orders.
insert into public.products (id, store_id, slug, price, stock) values
  ('00000000-0000-4000-8000-0000007382a1', '00000000-0000-4000-8000-000000000001', 'p738-prod-a', 100, 5),
  ('00000000-0000-4000-8000-0000007382b1', '00000000-0000-4000-8000-0000007380b0', 'p738-prod-b', 200, 5);
insert into public.product_translations (store_id, product_id, lang_code, title) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007382a1', 'az', 'Title A'),
  ('00000000-0000-4000-8000-0000007380b0', '00000000-0000-4000-8000-0000007382b1', 'az', 'Title B');
insert into public.product_variants (id, store_id, product_id, sku, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-0000007383a1', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007382a1', 'P738-A', 100, true, true),
  ('00000000-0000-4000-8000-0000007383b1', '00000000-0000-4000-8000-0000007380b0', '00000000-0000-4000-8000-0000007382b1', 'P738-B', 200, true, true),
  ('00000000-0000-4000-8000-0000007383a2', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007382a1', 'P738-AD', 100, false, true),
  ('00000000-0000-4000-8000-0000007383b2', '00000000-0000-4000-8000-0000007380b0', '00000000-0000-4000-8000-0000007382b1', 'P738-BD', 200, false, true),
  ('00000000-0000-4000-8000-0000007383a3', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007382a1', 'P738-AS', 25, false, false),
  ('00000000-0000-4000-8000-0000007383b3', '00000000-0000-4000-8000-0000007380b0', '00000000-0000-4000-8000-0000007382b1', 'P738-BS', 50, false, false);
insert into public.variant_barcodes (store_id, variant_id, barcode) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007383a2', '738000000001'),
  ('00000000-0000-4000-8000-0000007380b0', '00000000-0000-4000-8000-0000007383b2', '738000000002');
select public.set_opening_cost(v, 10) from unnest(array[
  '00000000-0000-4000-8000-0000007383a1','00000000-0000-4000-8000-0000007383b1',
  '00000000-0000-4000-8000-0000007383a2','00000000-0000-4000-8000-0000007383b2'
]::uuid[]) v;

insert into public.stock_movements (store_id, variant_id, quantity_delta, reason, reference_type, reference_id, posting_date, actor_id, note) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007383a2', 5, 'manual_adjustment', 'manual', 'd-a', now() - interval '120 days', '00000000-0000-4000-8000-0000007380a1', null),
  ('00000000-0000-4000-8000-0000007380b0', '00000000-0000-4000-8000-0000007383b2', 5, 'manual_adjustment', 'manual', 'd-b', now() - interval '120 days', '00000000-0000-4000-8000-0000007380b1', null),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007383a1', 5, 'manual_adjustment', 'manual', 's-a', now() - interval '10 days', '00000000-0000-4000-8000-0000007380a1', null),
  ('00000000-0000-4000-8000-0000007380b0', '00000000-0000-4000-8000-0000007383b1', 5, 'manual_adjustment', 'manual', 's-b', now() - interval '10 days', '00000000-0000-4000-8000-0000007380b1', null),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007383a1', -1, 'damage_write_off', 'manual', 'w-a', '2032-03-10 12:00+04', '00000000-0000-4000-8000-0000007380a1', 'damaged: test'),
  ('00000000-0000-4000-8000-0000007380b0', '00000000-0000-4000-8000-0000007383b1', -2, 'damage_write_off', 'manual', 'w-b', '2032-03-10 12:00+04', '00000000-0000-4000-8000-0000007380b1', 'damaged: test');

-- Voided counter sales (for get_loss_report) and posted non-tracked service sales (for get_margin_report).
insert into public.counter_sales (id, store_id, cashier_id, posted_by, sold_at, posting_date, status, payment_method, displayed_total, total_amount, payload_hash, voided_by, voided_at, void_reason) values
  ('00000000-0000-4000-8000-0000007385a1', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007380a1', '00000000-0000-4000-8000-0000007380a1', '2032-03-10 10:00+04', '2032-03-10 10:00+04', 'voided', 'cash', 100, 100, 'h-738-a1', '00000000-0000-4000-8000-0000007380a1', '2032-03-10 11:00+04', 'test'),
  ('00000000-0000-4000-8000-0000007385b1', '00000000-0000-4000-8000-0000007380b0', '00000000-0000-4000-8000-0000007380b1', '00000000-0000-4000-8000-0000007380b1', '2032-03-10 10:00+04', '2032-03-10 10:00+04', 'voided', 'cash', 600, 600, 'h-738-b1', '00000000-0000-4000-8000-0000007380b1', '2032-03-10 11:00+04', 'test'),
  ('00000000-0000-4000-8000-0000007385a2', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007380a1', '00000000-0000-4000-8000-0000007380a1', now() - interval '1 day', now() - interval '1 day', 'posted', 'cash', 25, 25, 'h-738-a2', null, null, null),
  ('00000000-0000-4000-8000-0000007385b2', '00000000-0000-4000-8000-0000007380b0', '00000000-0000-4000-8000-0000007380b1', '00000000-0000-4000-8000-0000007380b1', now() - interval '1 day', now() - interval '1 day', 'posted', 'cash', 100, 100, 'h-738-b2', null, null, null);
insert into public.counter_sale_lines (store_id, sale_id, line_no, variant_id, quantity, list_unit_price, charged_unit_price, net_line_total) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007385a1', 1, '00000000-0000-4000-8000-0000007383a1', 1, 100, 100, 100),
  ('00000000-0000-4000-8000-0000007380b0', '00000000-0000-4000-8000-0000007385b1', 1, '00000000-0000-4000-8000-0000007383b1', 3, 200, 200, 600),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007385a2', 1, '00000000-0000-4000-8000-0000007383a3', 1, 25, 25, 25),
  ('00000000-0000-4000-8000-0000007380b0', '00000000-0000-4000-8000-0000007385b2', 1, '00000000-0000-4000-8000-0000007383b3', 2, 50, 50, 100);
insert into public.payment_methods (store_id, code, label, active) values
  ('00000000-0000-4000-8000-0000007380b0', 'cash', 'Cash', true);
insert into public.counter_sale_payments (store_id, sale_id, method, amount) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007385a1', 'cash', 100),
  ('00000000-0000-4000-8000-0000007380b0', '00000000-0000-4000-8000-0000007385b1', 'cash', 600),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007385a2', 'cash', 25),
  ('00000000-0000-4000-8000-0000007380b0', '00000000-0000-4000-8000-0000007385b2', 'cash', 100);

-- Isolated future window (2031-03) for dashboard/store-metrics assertions.
insert into public.orders (id, store_id, user_id, customer_name, customer_phone, delivery_address, status, subtotal_azn, discount_azn, delivery_fee_azn, total_azn, created_at) values
  ('00000000-0000-4000-8000-0000007384a1', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007380a1', 'Buyer A', '+994501111111', 'Baku', 'delivered', 100, 0, 0, 100, '2031-03-15T10:00:00Z'),
  ('00000000-0000-4000-8000-0000007384b1', '00000000-0000-4000-8000-0000007380b0', '00000000-0000-4000-8000-0000007380b1', 'Buyer B', '+994502222222', 'Baku', 'delivered', 400, 0, 0, 400, '2031-03-15T10:00:00Z');
insert into public.order_items (store_id, order_id, product_id, variant_id, product_title_snapshot, product_price_snapshot, quantity, line_total) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007384a1', '00000000-0000-4000-8000-0000007382a1', '00000000-0000-4000-8000-0000007383a1', 'Prod A', 100, 1, 100),
  ('00000000-0000-4000-8000-0000007380b0', '00000000-0000-4000-8000-0000007384b1', '00000000-0000-4000-8000-0000007382b1', '00000000-0000-4000-8000-0000007383b1', 'Prod B', 200, 2, 400);
insert into public.stock_movements (store_id, variant_id, quantity_delta, reason, reference_type, reference_id, posting_date, actor_id) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000007383a1', -1, 'online_sale', 'order', '00000000-0000-4000-8000-0000007384a1', now() - interval '2 days', '00000000-0000-4000-8000-0000007380a1'),
  ('00000000-0000-4000-8000-0000007380b0', '00000000-0000-4000-8000-0000007383b1', -2, 'online_sale', 'order', '00000000-0000-4000-8000-0000007384b1', now() - interval '2 days', '00000000-0000-4000-8000-0000007380b1');

-- Temporarily switch owner to postgres (bypasses RLS) so every DB-01 test proves the SQL bodies isolate tenants on their own.
alter function public.get_dashboard_summary(timestamptz,timestamptz,timestamptz,timestamptz,text) owner to postgres;
alter function public.get_store_metrics_orders(timestamptz,timestamptz) owner to postgres;
alter function public.get_loss_report(date,date) owner to postgres;
alter function public.get_dead_stock_signals(integer) owner to postgres;
alter function public.get_margin_report(timestamptz,timestamptz,uuid) owner to postgres;
alter function public.get_reorder_suggestions(integer,integer,integer) owner to postgres;

-- Store B context (service_role + x-store-id), RLS bypassed.
set local request.jwt.claims = '{"role":"service_role"}';
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-0000007380b0"}';
select is((public.get_dashboard_summary('2031-03-01T00:00:00Z','2031-03-31T23:59:59Z','2031-02-01T00:00:00Z','2031-02-28T23:59:59Z')->'current'->>'revenue')::numeric, 400.00::numeric, 'DB-01 (no RLS): get_dashboard_summary revenue scopes to store B');
select is((public.get_dashboard_summary('2031-03-01T00:00:00Z','2031-03-31T23:59:59Z','2031-02-01T00:00:00Z','2031-02-28T23:59:59Z')->'top_products'->0->>'title'), 'Prod B', 'DB-01 (no RLS): get_dashboard_summary top_products scopes to store B');
select is((select count(*)::int from jsonb_array_elements(public.get_dashboard_summary('2031-03-01T00:00:00Z','2031-03-31T23:59:59Z','2031-02-01T00:00:00Z','2031-02-28T23:59:59Z')->'low_stock_products') e where e->>'id' = '00000000-0000-4000-8000-0000007382a1'), 0, 'DB-01 (no RLS): get_dashboard_summary low_stock hides store A');
select is((public.get_store_metrics_orders('2031-03-01T00:00:00Z','2031-03-31T23:59:59Z')->>'revenue_total')::numeric, 400.00::numeric, 'DB-01 (no RLS): get_store_metrics_orders scopes to store B');
select is((select sum(units) from public.get_loss_report('2032-03-01','2032-03-31')), 5::numeric, 'DB-01 (no RLS): get_loss_report write-off (2) + void (3) scopes to store B');
select is((select array_agg(variant_id order by variant_id) from public.get_dead_stock_signals(90) where variant_id in ('00000000-0000-4000-8000-0000007383a2','00000000-0000-4000-8000-0000007383b2')), array['00000000-0000-4000-8000-0000007383b2']::uuid[], 'DB-01 (no RLS): get_dead_stock_signals scopes to store B');
select is((select barcode from public.get_dead_stock_signals(90) where variant_id = '00000000-0000-4000-8000-0000007383b2'), '738000000002', 'DB-01 (no RLS): get_dead_stock_signals barcode scopes to store B');
select is((select array_agg(variant_id order by variant_id) from public.get_margin_report(now() - interval '5 days', now() + interval '1 day')), array['00000000-0000-4000-8000-0000007383b1','00000000-0000-4000-8000-0000007383b3']::uuid[], 'DB-01 (no RLS): get_margin_report tracked + non-tracked scopes to store B');
select is((select array_agg(variant_id order by variant_id) from public.get_reorder_suggestions(28,1000,1)), array['00000000-0000-4000-8000-0000007383b1']::uuid[], 'DB-01 (no RLS): get_reorder_suggestions scopes to store B');
select is((select product_title from public.get_reorder_suggestions(28,1000,1) where variant_id = '00000000-0000-4000-8000-0000007383b1'), 'Title B', 'DB-01 (no RLS): get_reorder_suggestions translation scopes to store B');

-- Store A context (service_role + x-store-id), RLS bypassed.
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-000000000001"}';
select is((public.get_dashboard_summary('2031-03-01T00:00:00Z','2031-03-31T23:59:59Z','2031-02-01T00:00:00Z','2031-02-28T23:59:59Z')->'current'->>'revenue')::numeric, 100.00::numeric, 'DB-01 (no RLS): get_dashboard_summary revenue scopes to store A');
select is((public.get_store_metrics_orders('2031-03-01T00:00:00Z','2031-03-31T23:59:59Z')->>'revenue_total')::numeric, 100.00::numeric, 'DB-01 (no RLS): get_store_metrics_orders scopes to store A');
select is((select sum(units) from public.get_loss_report('2032-03-01','2032-03-31')), 2::numeric, 'DB-01 (no RLS): get_loss_report write-off (1) + void (1) scopes to store A');
select is((select array_agg(variant_id order by variant_id) from public.get_dead_stock_signals(90) where variant_id in ('00000000-0000-4000-8000-0000007383a2','00000000-0000-4000-8000-0000007383b2')), array['00000000-0000-4000-8000-0000007383a2']::uuid[], 'DB-01 (no RLS): get_dead_stock_signals scopes to store A');
select is((select array_agg(variant_id order by variant_id) from public.get_margin_report(now() - interval '5 days', now() + interval '1 day') where variant_id in ('00000000-0000-4000-8000-0000007383a1','00000000-0000-4000-8000-0000007383b1','00000000-0000-4000-8000-0000007383a3','00000000-0000-4000-8000-0000007383b3')), array['00000000-0000-4000-8000-0000007383a1','00000000-0000-4000-8000-0000007383a3']::uuid[], 'DB-01 (no RLS): get_margin_report tracked + non-tracked scopes to store A');
select is((select array_agg(variant_id order by variant_id) from public.get_reorder_suggestions(28,1000,1) where variant_id in ('00000000-0000-4000-8000-0000007383a1','00000000-0000-4000-8000-0000007383b1')), array['00000000-0000-4000-8000-0000007383a1']::uuid[], 'DB-01 (no RLS): get_reorder_suggestions scopes to store A');

-- No store context, RLS bypassed: all six must return zero rows / zero revenue.
reset request.jwt.claims;
reset request.headers;
select is((public.get_dashboard_summary('2031-03-01T00:00:00Z','2031-03-31T23:59:59Z','2031-02-01T00:00:00Z','2031-02-28T23:59:59Z')->'current'->>'revenue')::numeric, 0::numeric, 'DB-01 (no RLS): get_dashboard_summary returns 0 with no store context');
select is((public.get_store_metrics_orders('2031-03-01T00:00:00Z','2031-03-31T23:59:59Z')->>'order_count')::bigint, 0::bigint, 'DB-01 (no RLS): get_store_metrics_orders returns 0 with no store context');
select is((select count(*)::int from public.get_loss_report('2032-03-01','2032-03-31')), 0, 'DB-01 (no RLS): get_loss_report returns 0 with no store context');
select is((select count(*)::int from public.get_dead_stock_signals(90)), 0, 'DB-01 (no RLS): get_dead_stock_signals returns 0 with no store context');
select is((select count(*)::int from public.get_margin_report(now() - interval '5 days', now() + interval '1 day')), 0, 'DB-01 (no RLS): get_margin_report returns 0 with no store context');
select is((select count(*)::int from public.get_reorder_suggestions(28,1000,1)), 0, 'DB-01 (no RLS): get_reorder_suggestions returns 0 with no store context');

-- Restore store_api ownership and spot-check store_api JWT role.
grant create on schema public to store_api;
alter function public.get_dashboard_summary(timestamptz,timestamptz,timestamptz,timestamptz,text) owner to store_api;
alter function public.get_store_metrics_orders(timestamptz,timestamptz) owner to store_api;
alter function public.get_loss_report(date,date) owner to store_api;
alter function public.get_dead_stock_signals(integer) owner to store_api;
alter function public.get_margin_report(timestamptz,timestamptz,uuid) owner to store_api;
alter function public.get_reorder_suggestions(integer,integer,integer) owner to store_api;
revoke create on schema public from store_api;

set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-0000007380b0"}';
select is((public.get_dashboard_summary('2031-03-01T00:00:00Z','2031-03-31T23:59:59Z','2031-02-01T00:00:00Z','2031-02-28T23:59:59Z')->'current'->>'revenue')::numeric, 400.00::numeric, 'DB-01 (store_api JWT): get_dashboard_summary scopes to store B');
select is((select sum(units) from public.get_loss_report('2032-03-01','2032-03-31')), 5::numeric, 'DB-01 (store_api JWT): get_loss_report scopes to store B');
select is((select array_agg(variant_id order by variant_id) from public.get_margin_report(now() - interval '5 days', now() + interval '1 day')), array['00000000-0000-4000-8000-0000007383b1','00000000-0000-4000-8000-0000007383b3']::uuid[], 'DB-01 (store_api JWT): get_margin_report scopes to store B');

select * from finish();
rollback;
