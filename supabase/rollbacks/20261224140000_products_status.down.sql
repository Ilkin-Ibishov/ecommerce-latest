-- Rollback of 20261224140000_products_status.sql. Run after the later #658 rollbacks (they read the column).
-- Drops the status of every product: a hidden or archived product is on sale again after this.
ALTER TABLE public.products
  DROP CONSTRAINT chk_products_status,
  DROP COLUMN status_changed_at,
  DROP COLUMN status;
