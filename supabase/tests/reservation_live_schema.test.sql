-- Live-schema security assertions for reservations and stock signals. They replace the
-- source-text checks in artifacts/store (m2c-*, invariant-stock-signals-schema) that read archived migrations.
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

-- Availability views: the full view is not public, the public view is.
select is(has_table_privilege('anon', 'public.product_variant_availability', 'SELECT'), false, 'anon cannot read the full availability view');
select is(has_table_privilege('authenticated', 'public.product_variant_availability', 'SELECT'), false, 'authenticated cannot read the full availability view');
select is(has_table_privilege('service_role', 'public.product_variant_availability', 'SELECT'), true, 'service_role reads the full availability view');
select is(has_table_privilege('anon', 'public.product_variant_public_availability', 'SELECT'), true, 'anon reads the public availability view');
select has_column('public', 'product_variant_availability', 'reserved_quantity', 'full view has reserved_quantity');
select has_column('public', 'product_variant_availability', 'available_quantity', 'full view has available_quantity');
select has_column('public', 'product_variant_availability', 'deficit_quantity', 'full view has deficit_quantity');
select hasnt_column('public', 'product_variant_public_availability', 'reserved_quantity', 'public view hides reserved_quantity');
select has_column('public', 'reservations_view', 'effective_status', 'reservations_view has effective_status');
select ok(pg_get_viewdef('public.reservations_view'::regclass) ~* 'expires_at\s*<\s*now\(\)', 'effective_status expires holds by expires_at');

select ok(coalesce((select reloptions from pg_class where oid = 'public.reservations_view'::regclass) && array['security_invoker=true', 'security_invoker=on'], false), 'reservations_view is security_invoker');
select ok(coalesce((select reloptions from pg_class where oid = 'public.product_variant_availability'::regclass) && array['security_invoker=true', 'security_invoker=on'], false), 'product_variant_availability is security_invoker');

-- Stock-changing RPCs exist, run as definer, and carry their error codes.
-- S4: an online order holds its stock when placed (reserve_order_stock, called by place_order) instead of taking it
-- out with decrement_order_stock, which is gone; the same four checks now read the new path.
select hasnt_function('public', 'decrement_order_stock', array['uuid', 'jsonb', 'uuid'], 'decrement_order_stock is gone');
select ok((select prosecdef from pg_proc where oid = 'public.place_order(uuid, uuid, text, text, text, numeric, numeric, numeric, jsonb, text, numeric, uuid, jsonb)'::regprocedure), 'place_order is SECURITY DEFINER');
select ok((select prosrc from pg_proc where oid = 'public.reserve_order_stock(uuid, uuid, jsonb)'::regprocedure) ~* 'ST014', 'reserve_order_stock raises ST014');
select ok((select prosrc from pg_proc where oid = 'public.reserve_order_stock(uuid, uuid, jsonb)'::regprocedure) ~* 'for update', 'reserve_order_stock locks variant rows');
select ok((select prosrc from pg_proc where oid = 'public.fulfil_reservation(uuid, uuid, numeric, text, uuid)'::regprocedure) ~* 'ST015', 'fulfil_reservation raises ST015');

-- Stock signal RPCs return exactly the columns the API zod schemas (inventory-signals.ts) expect, in order.
select is((select proargnames[3:] from pg_proc where oid = 'public.get_low_stock_signals(text, text)'::regprocedure)::text[],
  array['variant_id','product_id','product_title','variant_sku','barcode','unit_of_measure','on_hand','reserved_quantity','available_quantity','threshold','status'],
  'get_low_stock_signals columns');
select is((select proargnames from pg_proc where oid = 'public.get_dead_stock_signals(integer)'::regprocedure)::text[],
  array['p_days','variant_id','product_id','product_title','variant_sku','barcode','unit_of_measure','on_hand','days_since_last_sale','days_since_first_receipt','unit_cost','capital_tied_up'],
  'get_dead_stock_signals args and columns');
select is((select proargnames from pg_proc where oid = 'public.get_reorder_suggestions(integer, integer, integer)'::regprocedure)::text[],
  array['p_window_days','p_target_days','p_min_sales','variant_id','product_id','product_title','variant_sku','barcode','unit_of_measure','supplier_id','supplier_name','supplier_contact','on_hand','reserved_quantity','available_quantity','units_sold_window','sales_count','velocity','days_of_cover','suggested_qty','has_enough_data'],
  'get_reorder_suggestions args and columns');

select * from finish();
rollback;
