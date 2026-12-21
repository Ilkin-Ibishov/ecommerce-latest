-- #540 F4 (docs/design-notes/rbac-v1.md §9.3 "Price trigger (Y2)"; S43): drop trigger product_variants_guard_price
-- and its function trg_guard_staff_price_update. The trigger stopped a users.role = 'staff' session from changing
-- product_variants.price, by looking up auth.uid(). It never fired for API writes (service role, auth.uid() is NULL),
-- and since 20261221120000_rbac_close_catalog_writes.sql no browser role may UPDATE product_variants at all, so it
-- can no longer fire for anyone. Price changes are protected by the API (products.manage) only; the pgTAP test
-- rbac_policies.test.sql asserts that authenticated has no UPDATE on product_variants.
--
-- No data changes: the same on an empty database and on one with rows.
-- Rollback: supabase/rollbacks/20261221120300_drop_variant_price_guard.down.sql
DROP TRIGGER product_variants_guard_price ON public.product_variants;
DROP FUNCTION public.trg_guard_staff_price_update();
