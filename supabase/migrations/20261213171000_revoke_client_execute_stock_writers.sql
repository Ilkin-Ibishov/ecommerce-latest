-- Issue #302 (stock audit): client roles could call the stock-writing functions directly.
-- set_product_stock_safe and set_variant_stock_safe are SECURITY INVOKER and set on_hand to any target;
-- increment_stock and decrement_stock_safe change it by a delta. The API calls them only with the
-- service-role client (routes/admin/products-pricing.ts), and SQL callers run as their own definer. EXECUTE
-- stays with postgres and service_role, and store_api (the API's store-bound role, which had it through
-- PUBLIC) gets an explicit grant like the other store-aware stock functions. Applies the same way to an empty database and to one
-- with rows: grants only, no data touched.

revoke execute on function public.set_product_stock_safe(uuid, numeric, uuid, text, text) from public, anon, authenticated;
revoke execute on function public.set_variant_stock_safe(uuid, numeric, uuid, text, text) from public, anon, authenticated;
revoke execute on function public.increment_stock(uuid, numeric, uuid, text) from public, anon, authenticated;
revoke execute on function public.decrement_stock_safe(uuid, numeric, uuid, text) from public, anon, authenticated;

grant execute on function public.set_product_stock_safe(uuid, numeric, uuid, text, text) to store_api;
grant execute on function public.set_variant_stock_safe(uuid, numeric, uuid, text, text) to store_api;
grant execute on function public.increment_stock(uuid, numeric, uuid, text) to store_api;
grant execute on function public.decrement_stock_safe(uuid, numeric, uuid, text) to store_api;
