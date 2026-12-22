-- Rollback for 20261221170100_payment_channel_columns.sql
DROP FUNCTION IF EXISTS public.installment_limit_months(uuid);

ALTER TABLE public.bank_settings DROP COLUMN IF EXISTS installment_default_months;
ALTER TABLE public.products DROP COLUMN IF EXISTS installment_max_months;
ALTER TABLE public.categories DROP COLUMN IF EXISTS installment_max_months;

DROP INDEX IF EXISTS public.idx_bank_payouts_channel;
ALTER TABLE public.bank_payouts
  DROP CONSTRAINT IF EXISTS chk_bank_payouts_channel,
  DROP CONSTRAINT IF EXISTS bank_payouts_channel_fkey,
  DROP COLUMN IF EXISTS channel_id;

DROP INDEX IF EXISTS public.idx_customer_return_refunds_channel;
ALTER TABLE public.customer_return_refunds
  DROP CONSTRAINT IF EXISTS chk_customer_return_refunds_comm,
  DROP CONSTRAINT IF EXISTS customer_return_refunds_channel_fkey,
  DROP COLUMN IF EXISTS commission_reversed,
  DROP COLUMN IF EXISTS channel_id,
  DROP CONSTRAINT IF EXISTS customer_return_refunds_method_check,
  ADD CONSTRAINT customer_return_refunds_method_check
    CHECK (method IN ('cash', 'card', 'card_to_card', 'debt'));

DROP INDEX IF EXISTS public.idx_counter_debt_entries_channel;
ALTER TABLE public.counter_debt_entries
  DROP CONSTRAINT IF EXISTS chk_counter_debt_entries_comm,
  DROP CONSTRAINT IF EXISTS counter_debt_entries_channel_fkey,
  DROP COLUMN IF EXISTS commission_est,
  DROP COLUMN IF EXISTS commission_fixed,
  DROP COLUMN IF EXISTS commission_pct,
  DROP COLUMN IF EXISTS channel_id;

DROP INDEX IF EXISTS public.idx_courier_handover_orders_channel;
ALTER TABLE public.courier_handover_orders
  DROP CONSTRAINT IF EXISTS chk_courier_handover_orders_comm,
  DROP CONSTRAINT IF EXISTS courier_handover_orders_channel_fkey,
  DROP COLUMN IF EXISTS commission_est,
  DROP COLUMN IF EXISTS commission_fixed,
  DROP COLUMN IF EXISTS commission_pct,
  DROP COLUMN IF EXISTS channel_id;

DROP INDEX IF EXISTS public.idx_reservation_payments_channel;
ALTER TABLE public.reservation_payments
  DROP CONSTRAINT IF EXISTS chk_reservation_payments_comm,
  DROP CONSTRAINT IF EXISTS reservation_payments_channel_fkey,
  DROP COLUMN IF EXISTS commission_est,
  DROP COLUMN IF EXISTS commission_fixed,
  DROP COLUMN IF EXISTS commission_pct,
  DROP COLUMN IF EXISTS channel_id;

DROP INDEX IF EXISTS public.idx_pickup_payments_channel;
ALTER TABLE public.pickup_payments
  DROP CONSTRAINT IF EXISTS chk_pickup_payments_comm,
  DROP CONSTRAINT IF EXISTS pickup_payments_channel_fkey,
  DROP COLUMN IF EXISTS commission_est,
  DROP COLUMN IF EXISTS commission_fixed,
  DROP COLUMN IF EXISTS commission_pct,
  DROP COLUMN IF EXISTS channel_id;

DROP INDEX IF EXISTS public.idx_counter_sale_payments_channel;
ALTER TABLE public.counter_sale_payments
  DROP CONSTRAINT IF EXISTS chk_counter_sale_payments_comm,
  DROP CONSTRAINT IF EXISTS counter_sale_payments_channel_fkey,
  DROP COLUMN IF EXISTS markup_amount,
  DROP COLUMN IF EXISTS commission_est,
  DROP COLUMN IF EXISTS commission_fixed,
  DROP COLUMN IF EXISTS commission_pct,
  DROP COLUMN IF EXISTS channel_id;
