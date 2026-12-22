-- A till sale line may carry its own discount: what was typed (discount_type, discount_value) and the AZN taken off the
-- whole line (line_discount). The unit price and price_mismatch stay as they are, so the owner can tell a discount from
-- a changed price. net_line_total is already after this discount, so returns and reports need no change.
-- Empty database: nothing to fill. Existing rows: they read as "no line discount" (null, null, 0.00). There is no
-- backfill, because whether an old price cut was meant as a discount was never recorded.
-- RLS, grants and triggers do not change; trg_guard_counter_sale_line_change keeps the new columns immutable too.
-- Rollback: supabase/rollbacks/20261222090000_counter_sale_lines_discount.down.sql
ALTER TABLE public.counter_sale_lines
  ADD COLUMN discount_type text,
  ADD COLUMN discount_value numeric(10,2),
  ADD COLUMN line_discount numeric(12,2) NOT NULL DEFAULT 0,
  ADD CONSTRAINT chk_counter_sale_lines_discount CHECK (
    (discount_type IS NULL AND discount_value IS NULL AND line_discount = 0)
    OR (discount_type IS NOT NULL AND discount_type IN ('percent', 'amount')
        AND discount_value IS NOT NULL AND discount_value > 0
        AND (discount_type = 'amount' OR discount_value <= 100)
        AND line_discount >= 0 AND line_discount <= charged_unit_price * quantity
        AND (discount_type = 'percent' OR line_discount = discount_value)));
