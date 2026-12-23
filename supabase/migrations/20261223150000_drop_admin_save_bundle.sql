-- #341: the old till bundles' API routes are removed (S13 gift boxes replaced them), and admin_save_bundle was called
-- only by POST and PUT /admin/bundles. Nothing else calls it (no function body, no view), so it is dropped with its
-- grants. The bundles and bundle_lines tables and counter_sale_lines.bundle_id stay for old sales. No rows change:
-- applies the same to an empty database and to one with data.
-- Rollback: supabase/rollbacks/20261223150000_drop_admin_save_bundle.down.sql
DROP FUNCTION public.admin_save_bundle(uuid, text, numeric, boolean, uuid, jsonb);
