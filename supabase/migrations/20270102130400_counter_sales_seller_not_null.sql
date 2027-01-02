-- #959 (docs/design-notes/earn-02.md): counter_sales.seller_id becomes NOT NULL after the till inserts write it.
-- The before-insert fill still sets seller_id from cashier_id when a direct insert leaves it null.
-- Applies to an empty database and to one with rows: every existing sale was backfilled from cashier_id.
-- Rollback: supabase/rollbacks/20270102130400_counter_sales_seller_not_null.down.sql

ALTER TABLE public.counter_sales ALTER COLUMN seller_id SET NOT NULL;
