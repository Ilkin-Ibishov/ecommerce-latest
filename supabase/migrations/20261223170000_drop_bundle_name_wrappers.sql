-- #640: the API that calls save_bundle and break_bundles (#447) runs on the test server (deployed 2026-12-23
-- 18:31 UTC), so the two wrappers that kept the old names working are dropped. No function body, view or API code
-- calls them. No rows change: applies the same to an empty database and to one with data.
-- Production: deploy the API from the same main as these migrations, since an API older than #447 calls the old names.
-- Rollback: supabase/rollbacks/20261223170000_drop_bundle_name_wrappers.down.sql
DROP FUNCTION public.save_gift_box(uuid, uuid, jsonb);
DROP FUNCTION public.break_gift_boxes(uuid, integer, text, uuid);
