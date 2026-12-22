-- Rollback of 20261222090000_counter_sale_lines_discount.sql. Plain SQL, not applied by any tool.
-- Run it after 20261222090100's rollback. It refuses once a sale has a line discount: dropping the columns would lose
-- what the customer was given. The unused columns do no harm under the old function, so then leave them.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.counter_sale_lines WHERE discount_type IS NOT NULL) THEN
    RAISE EXCEPTION 'Some sales have a line discount; keep the columns';
  END IF;
END $$;
ALTER TABLE public.counter_sale_lines
  DROP CONSTRAINT chk_counter_sale_lines_discount,
  DROP COLUMN discount_type,
  DROP COLUMN discount_value,
  DROP COLUMN line_discount;
