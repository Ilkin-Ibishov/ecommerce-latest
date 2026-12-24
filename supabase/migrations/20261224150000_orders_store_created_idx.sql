-- #687 (SATIO-API-5): get_dashboard_summary reads one store's orders by created_at range and newest first.
-- RLS adds store_id to every read; orders_created_idx only indexes (created_at DESC) without store_id, so
-- leading with store_id lets Postgres satisfy tenant-scoped date windows and recent-order reads directly.
-- Applies to an empty database and to one with rows (plain CREATE INDEX, matching repo convention).
-- Rollback: supabase/rollbacks/20261224150000_orders_store_created_idx.down.sql
CREATE INDEX idx_orders_store_created ON public.orders (store_id, created_at DESC);
