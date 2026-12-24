-- #658: a product is active, hidden or archived (owner decisions 2026-12-13 Q11 and 2026-12-23).
--   active   : on the shop window, in the cart and checkout, at the till.
--   hidden   : off the shop window and out of online orders, still sold at the till and in phone orders (rule Q11).
--   archived : sold nowhere; its history (sales, receipts, returns, movements) stays as it is and it can be restored.
-- One text column with a CHECK, not two booleans, so the states cannot contradict each other.
-- status_changed_at is stamped by trg_products_zz_status (next migrations); NULL for a product never changed.
-- Every existing product becomes active, so nothing changes for a shop until the owner hides or archives a product.
-- Applies to an empty database and to one with rows (the default fills existing rows).
-- Rollback: supabase/rollbacks/20261224140000_products_status.down.sql
ALTER TABLE public.products
  ADD COLUMN status text NOT NULL DEFAULT 'active',
  ADD COLUMN status_changed_at timestamptz,
  ADD CONSTRAINT chk_products_status CHECK (status IN ('active', 'hidden', 'archived'));
