-- Issue #302: only the server (service_role, store_api) may call the functions that write stock.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

select is(has_function_privilege('anon', 'public.set_product_stock_safe(uuid,numeric,uuid,text,text)', 'EXECUTE'), false, 'anon cannot set product stock');
select is(has_function_privilege('authenticated', 'public.set_product_stock_safe(uuid,numeric,uuid,text,text)', 'EXECUTE'), false, 'authenticated cannot set product stock');
select is(has_function_privilege('service_role', 'public.set_product_stock_safe(uuid,numeric,uuid,text,text)', 'EXECUTE'), true, 'service_role can set product stock');

select is(has_function_privilege('anon', 'public.set_variant_stock_safe(uuid,numeric,uuid,text,text)', 'EXECUTE'), false, 'anon cannot set variant stock');
select is(has_function_privilege('authenticated', 'public.set_variant_stock_safe(uuid,numeric,uuid,text,text)', 'EXECUTE'), false, 'authenticated cannot set variant stock');
select is(has_function_privilege('service_role', 'public.set_variant_stock_safe(uuid,numeric,uuid,text,text)', 'EXECUTE'), true, 'service_role can set variant stock');

select is(has_function_privilege('anon', 'public.increment_stock(uuid,numeric,uuid,text)', 'EXECUTE'), false, 'anon cannot increment stock');
select is(has_function_privilege('authenticated', 'public.increment_stock(uuid,numeric,uuid,text)', 'EXECUTE'), false, 'authenticated cannot increment stock');
select is(has_function_privilege('service_role', 'public.increment_stock(uuid,numeric,uuid,text)', 'EXECUTE'), true, 'service_role can increment stock');

select is(has_function_privilege('anon', 'public.decrement_stock_safe(uuid,numeric,uuid,text)', 'EXECUTE'), false, 'anon cannot decrement stock');
select is(has_function_privilege('authenticated', 'public.decrement_stock_safe(uuid,numeric,uuid,text)', 'EXECUTE'), false, 'authenticated cannot decrement stock');
select is(has_function_privilege('service_role', 'public.decrement_stock_safe(uuid,numeric,uuid,text)', 'EXECUTE'), true, 'service_role can decrement stock');

select is(has_function_privilege('store_api', 'public.set_product_stock_safe(uuid,numeric,uuid,text,text)', 'EXECUTE'), true, 'store_api can call set_product_stock_safe');
select is(has_function_privilege('store_api', 'public.set_variant_stock_safe(uuid,numeric,uuid,text,text)', 'EXECUTE'), true, 'store_api can call set_variant_stock_safe');
select is(has_function_privilege('store_api', 'public.increment_stock(uuid,numeric,uuid,text)', 'EXECUTE'), true, 'store_api can call increment_stock');
select is(has_function_privilege('store_api', 'public.decrement_stock_safe(uuid,numeric,uuid,text)', 'EXECUTE'), true, 'store_api can call decrement_stock_safe');

select * from finish();
rollback;
