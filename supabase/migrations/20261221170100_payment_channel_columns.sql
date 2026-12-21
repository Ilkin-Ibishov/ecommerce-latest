-- #407 PR 2 (docs/design-notes/bank-commission-407.md §3, §4): snapshot columns on payment rows and refunds,
-- channel_id on bank_payouts, installment limits on categories/products/bank_settings, and installment_limit_months().
-- Applies cleanly to an empty database and to one with existing rows (new columns are nullable or have defaults).
-- Rollback: supabase/rollbacks/20261221170100_payment_channel_columns.down.sql

ALTER TABLE public.counter_sale_payments
  ADD COLUMN channel_id uuid,
  ADD COLUMN commission_pct numeric(5,2),
  ADD COLUMN commission_fixed numeric(12,2),
  ADD COLUMN commission_est numeric(12,2),
  ADD COLUMN markup_amount numeric(12,2) NOT NULL DEFAULT 0,
  ADD CONSTRAINT counter_sale_payments_channel_fkey FOREIGN KEY (store_id, channel_id)
    REFERENCES public.payment_channels(store_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT chk_counter_sale_payments_comm CHECK (
    (method IN ('card', 'installment')
      OR (channel_id IS NULL AND commission_pct IS NULL AND commission_fixed IS NULL AND commission_est IS NULL))
    AND (method = 'installment' OR markup_amount = 0)
    AND ((commission_pct IS NULL AND commission_fixed IS NULL AND commission_est IS NULL)
      OR (commission_pct IS NOT NULL AND commission_fixed IS NOT NULL AND commission_est IS NOT NULL))
    AND (commission_pct IS NULL OR (commission_pct >= 0 AND commission_pct <= 30))
    AND (commission_fixed IS NULL OR (commission_fixed >= 0 AND commission_fixed <= 100))
    AND (commission_est IS NULL OR commission_est >= 0)
    AND markup_amount >= 0
  );
CREATE INDEX idx_counter_sale_payments_channel ON public.counter_sale_payments (store_id, channel_id)
  WHERE channel_id IS NOT NULL;

ALTER TABLE public.pickup_payments
  ADD COLUMN channel_id uuid,
  ADD COLUMN commission_pct numeric(5,2),
  ADD COLUMN commission_fixed numeric(12,2),
  ADD COLUMN commission_est numeric(12,2),
  ADD CONSTRAINT pickup_payments_channel_fkey FOREIGN KEY (store_id, channel_id)
    REFERENCES public.payment_channels(store_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT chk_pickup_payments_comm CHECK (
    (method = 'card'
      OR (channel_id IS NULL AND commission_pct IS NULL AND commission_fixed IS NULL AND commission_est IS NULL))
    AND ((commission_pct IS NULL AND commission_fixed IS NULL AND commission_est IS NULL)
      OR (commission_pct IS NOT NULL AND commission_fixed IS NOT NULL AND commission_est IS NOT NULL))
    AND (commission_pct IS NULL OR (commission_pct >= 0 AND commission_pct <= 30))
    AND (commission_fixed IS NULL OR (commission_fixed >= 0 AND commission_fixed <= 100))
    AND (commission_est IS NULL OR commission_est >= 0)
  );
CREATE INDEX idx_pickup_payments_channel ON public.pickup_payments (store_id, channel_id)
  WHERE channel_id IS NOT NULL;

ALTER TABLE public.reservation_payments
  ADD COLUMN channel_id uuid,
  ADD COLUMN commission_pct numeric(5,2),
  ADD COLUMN commission_fixed numeric(12,2),
  ADD COLUMN commission_est numeric(12,2),
  ADD CONSTRAINT reservation_payments_channel_fkey FOREIGN KEY (store_id, channel_id)
    REFERENCES public.payment_channels(store_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT chk_reservation_payments_comm CHECK (
    (method = 'card'
      OR (channel_id IS NULL AND commission_pct IS NULL AND commission_fixed IS NULL AND commission_est IS NULL))
    AND ((commission_pct IS NULL AND commission_fixed IS NULL AND commission_est IS NULL)
      OR (commission_pct IS NOT NULL AND commission_fixed IS NOT NULL AND commission_est IS NOT NULL))
    AND (commission_pct IS NULL OR (commission_pct >= 0 AND commission_pct <= 30))
    AND (commission_fixed IS NULL OR (commission_fixed >= 0 AND commission_fixed <= 100))
    AND (commission_est IS NULL OR commission_est >= 0)
  );
CREATE INDEX idx_reservation_payments_channel ON public.reservation_payments (store_id, channel_id)
  WHERE channel_id IS NOT NULL;

ALTER TABLE public.courier_handover_orders
  ADD COLUMN channel_id uuid,
  ADD COLUMN commission_pct numeric(5,2),
  ADD COLUMN commission_fixed numeric(12,2),
  ADD COLUMN commission_est numeric(12,2),
  ADD CONSTRAINT courier_handover_orders_channel_fkey FOREIGN KEY (store_id, channel_id)
    REFERENCES public.payment_channels(store_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT chk_courier_handover_orders_comm CHECK (
    (method = 'card'
      OR (channel_id IS NULL AND commission_pct IS NULL AND commission_fixed IS NULL AND commission_est IS NULL))
    AND ((commission_pct IS NULL AND commission_fixed IS NULL AND commission_est IS NULL)
      OR (commission_pct IS NOT NULL AND commission_fixed IS NOT NULL AND commission_est IS NOT NULL))
    AND (commission_pct IS NULL OR (commission_pct >= 0 AND commission_pct <= 30))
    AND (commission_fixed IS NULL OR (commission_fixed >= 0 AND commission_fixed <= 100))
    AND (commission_est IS NULL OR commission_est >= 0)
  );
CREATE INDEX idx_courier_handover_orders_channel ON public.courier_handover_orders (store_id, channel_id)
  WHERE channel_id IS NOT NULL;

ALTER TABLE public.counter_debt_entries
  ADD COLUMN channel_id uuid,
  ADD COLUMN commission_pct numeric(5,2),
  ADD COLUMN commission_fixed numeric(12,2),
  ADD COLUMN commission_est numeric(12,2),
  ADD CONSTRAINT counter_debt_entries_channel_fkey FOREIGN KEY (store_id, channel_id)
    REFERENCES public.payment_channels(store_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT chk_counter_debt_entries_comm CHECK (
    ((kind = 'repayment' AND method = 'card')
      OR (channel_id IS NULL AND commission_pct IS NULL AND commission_fixed IS NULL AND commission_est IS NULL))
    AND ((commission_pct IS NULL AND commission_fixed IS NULL AND commission_est IS NULL)
      OR (commission_pct IS NOT NULL AND commission_fixed IS NOT NULL AND commission_est IS NOT NULL))
    AND (commission_pct IS NULL OR (commission_pct >= 0 AND commission_pct <= 30))
    AND (commission_fixed IS NULL OR (commission_fixed >= 0 AND commission_fixed <= 100))
    AND (commission_est IS NULL OR commission_est >= 0)
  );
CREATE INDEX idx_counter_debt_entries_channel ON public.counter_debt_entries (store_id, channel_id)
  WHERE channel_id IS NOT NULL;

ALTER TABLE public.customer_return_refunds
  DROP CONSTRAINT customer_return_refunds_method_check,
  ADD CONSTRAINT customer_return_refunds_method_check
    CHECK (method IN ('cash', 'card', 'card_to_card', 'debt', 'installment')),
  ADD COLUMN channel_id uuid,
  ADD COLUMN commission_reversed numeric(12,2) NOT NULL DEFAULT 0,
  ADD CONSTRAINT customer_return_refunds_channel_fkey FOREIGN KEY (store_id, channel_id)
    REFERENCES public.payment_channels(store_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT chk_customer_return_refunds_comm CHECK (
    (method IN ('card', 'installment') OR (channel_id IS NULL AND commission_reversed = 0))
    AND commission_reversed >= 0
  );
CREATE INDEX idx_customer_return_refunds_channel ON public.customer_return_refunds (store_id, channel_id)
  WHERE channel_id IS NOT NULL;

ALTER TABLE public.bank_payouts
  ADD COLUMN channel_id uuid,
  ADD CONSTRAINT bank_payouts_channel_fkey FOREIGN KEY (store_id, channel_id)
    REFERENCES public.payment_channels(store_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT chk_bank_payouts_channel CHECK (kind = 'payout' OR channel_id IS NULL);
CREATE INDEX idx_bank_payouts_channel ON public.bank_payouts (store_id, channel_id)
  WHERE channel_id IS NOT NULL;

ALTER TABLE public.categories
  ADD COLUMN installment_max_months integer
    CHECK (installment_max_months IS NULL OR (installment_max_months BETWEEN 0 AND 36));

ALTER TABLE public.products
  ADD COLUMN installment_max_months integer
    CHECK (installment_max_months IS NULL OR (installment_max_months BETWEEN 0 AND 36));

ALTER TABLE public.bank_settings
  ADD COLUMN installment_default_months integer
    CHECK (installment_default_months IS NULL OR (installment_default_months BETWEEN 1 AND 36));

-- Effective installment limit in months for a variant (BR-6, BR-6a, BR-7):
-- product -> shortest non-null category limit -> store default (NULL = no installments, 0 = never).
CREATE FUNCTION public.installment_limit_months(p_variant_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT COALESCE(
    p.installment_max_months,
    (
      SELECT min(c.installment_max_months)
      FROM public.product_categories pc
      JOIN public.categories c ON c.id = pc.category_id AND c.store_id = p.store_id
      WHERE pc.product_id = p.id AND c.installment_max_months IS NOT NULL
    ),
    (
      SELECT bs.installment_default_months
      FROM public.bank_settings bs
      WHERE bs.store_id = p.store_id
    )
  )
  FROM public.product_variants pv
  JOIN public.products p ON p.id = pv.product_id AND p.store_id = pv.store_id
  WHERE pv.id = p_variant_id
$function$;
REVOKE ALL ON FUNCTION public.installment_limit_months(uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.installment_limit_months(uuid) TO service_role;
