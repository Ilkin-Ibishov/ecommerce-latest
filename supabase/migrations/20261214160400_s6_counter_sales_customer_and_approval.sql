-- S6 till payments (design note §1.2): the header's deprecated payment_method shows one method or 'split'; a debt sale
-- names its till customer; a seller's sale held for the owner lists why (approval_reasons). Both new columns are
-- written by post_counter_sale's insert only: the header guard (20261214130200) lets no later step change them.
-- Existing rows keep their values (NULL for the new columns): the same on an empty database and on one with rows.
ALTER TABLE public.counter_sales DROP CONSTRAINT counter_sales_payment_method_check;
ALTER TABLE public.counter_sales ADD CONSTRAINT counter_sales_payment_method_check
  CHECK (payment_method IN ('cash', 'card', 'other', 'card_to_card', 'debt', 'split'));

ALTER TABLE public.counter_sales ADD COLUMN customer_id uuid;
ALTER TABLE public.counter_sales ADD COLUMN approval_reasons text[];
ALTER TABLE public.counter_sales ADD CONSTRAINT counter_sales_customer_id_fkey FOREIGN KEY (store_id, customer_id)
  REFERENCES public.counter_customers(store_id, id) ON DELETE RESTRICT;
ALTER TABLE public.counter_sales ADD CONSTRAINT chk_counter_sales_approval_reasons CHECK (
  approval_reasons IS NULL OR (cardinality(approval_reasons) > 0 AND approval_reasons
    <@ ARRAY['discount_limit', 'below_cost', 'debt_limit', 'debt_overdue', 'debt_cap']::text[]));
ALTER TABLE public.counter_sales ADD CONSTRAINT chk_counter_needs_owner_reason_values CHECK (
  needs_owner_reason IS NULL OR needs_owner_reason IN ('on_hand', 'approval'));
CREATE INDEX idx_counter_sales_customer ON public.counter_sales (store_id, customer_id) WHERE customer_id IS NOT NULL;
