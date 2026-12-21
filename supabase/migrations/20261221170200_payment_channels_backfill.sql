-- #407 PR 2 (docs/design-notes/bank-commission-407.md §8): backfill default payment method 'installment', one POS
-- terminal per store with its current bank_settings rate (or 0 if none), and snapshot existing card payments/payouts.
-- Empty database: the default store gets 'installment' in payment_methods and one POS terminal 'Kart terminalı' at 0 %.
-- Database with existing rows: each store gets its terminal at bank_settings.commission_pct (or 0), and all existing
-- card payment rows and payouts link to that terminal with a snapshot at that rate, preserving current estimates.
-- Rollback: supabase/rollbacks/20261221170200_payment_channels_backfill.down.sql

INSERT INTO public.payment_methods (store_id, code, label, active)
SELECT s.id, 'installment', 'Taksit', true
FROM public.stores s
ON CONFLICT (store_id, code) DO NOTHING;

WITH created_channels AS (
  INSERT INTO public.payment_channels (store_id, kind, label, bank_name, refund_returns_commission, active, created_by)
  SELECT s.id, 'pos', 'Kart terminalı', 'Kart terminalı', false, true, bs.updated_by
  FROM public.stores s
  LEFT JOIN public.bank_settings bs ON bs.store_id = s.id
  WHERE NOT EXISTS (
    SELECT 1 FROM public.payment_channels pc
    WHERE pc.store_id = s.id AND pc.kind = 'pos'
  )
  RETURNING id, store_id, created_by
)
INSERT INTO public.payment_channel_rates (store_id, channel_id, pct, fixed_fee, created_by)
SELECT cc.store_id, cc.id, COALESCE(bs.commission_pct, 0), 0, cc.created_by
FROM created_channels cc
LEFT JOIN public.bank_settings bs ON bs.store_id = cc.store_id;

ALTER TABLE public.counter_sale_payments DISABLE TRIGGER counter_sale_payments_no_update_delete;
ALTER TABLE public.pickup_payments DISABLE TRIGGER trg_pickup_payments_append_only;
ALTER TABLE public.reservation_payments DISABLE TRIGGER trg_reservation_payments_append_only;
ALTER TABLE public.courier_handover_orders DISABLE TRIGGER trg_courier_handover_orders_guard;
ALTER TABLE public.counter_debt_entries DISABLE TRIGGER trg_counter_debt_entries_append_only;
ALTER TABLE public.customer_return_refunds DISABLE TRIGGER trg_customer_return_refunds_append_only;
ALTER TABLE public.bank_payouts DISABLE TRIGGER trg_bank_payouts_append_only;

WITH store_pos AS (
  SELECT DISTINCT ON (pc.store_id)
    pc.store_id,
    pc.id AS channel_id,
    COALESCE(r.pct, 0::numeric(5,2)) AS pct
  FROM public.payment_channels pc
  LEFT JOIN LATERAL public.payment_channel_rate(pc.id) r ON true
  WHERE pc.kind = 'pos'
  ORDER BY pc.store_id, pc.created_at ASC, pc.id ASC
)
UPDATE public.counter_sale_payments p
SET channel_id = sp.channel_id,
    commission_pct = sp.pct,
    commission_fixed = 0,
    commission_est = round(p.amount * sp.pct / 100, 2)
FROM store_pos sp
WHERE p.store_id = sp.store_id AND p.method = 'card' AND p.channel_id IS NULL;

WITH store_pos AS (
  SELECT DISTINCT ON (pc.store_id)
    pc.store_id,
    pc.id AS channel_id,
    COALESCE(r.pct, 0::numeric(5,2)) AS pct
  FROM public.payment_channels pc
  LEFT JOIN LATERAL public.payment_channel_rate(pc.id) r ON true
  WHERE pc.kind = 'pos'
  ORDER BY pc.store_id, pc.created_at ASC, pc.id ASC
)
UPDATE public.pickup_payments pp
SET channel_id = sp.channel_id,
    commission_pct = sp.pct,
    commission_fixed = 0,
    commission_est = round(pp.amount * sp.pct / 100, 2)
FROM store_pos sp
WHERE pp.store_id = sp.store_id AND pp.method = 'card' AND pp.channel_id IS NULL;

WITH store_pos AS (
  SELECT DISTINCT ON (pc.store_id)
    pc.store_id,
    pc.id AS channel_id,
    COALESCE(r.pct, 0::numeric(5,2)) AS pct
  FROM public.payment_channels pc
  LEFT JOIN LATERAL public.payment_channel_rate(pc.id) r ON true
  WHERE pc.kind = 'pos'
  ORDER BY pc.store_id, pc.created_at ASC, pc.id ASC
)
UPDATE public.reservation_payments rp
SET channel_id = sp.channel_id,
    commission_pct = sp.pct,
    commission_fixed = 0,
    commission_est = round(rp.amount * sp.pct / 100, 2)
FROM store_pos sp
WHERE rp.store_id = sp.store_id AND rp.method = 'card' AND rp.channel_id IS NULL;

WITH store_pos AS (
  SELECT DISTINCT ON (pc.store_id)
    pc.store_id,
    pc.id AS channel_id,
    COALESCE(r.pct, 0::numeric(5,2)) AS pct
  FROM public.payment_channels pc
  LEFT JOIN LATERAL public.payment_channel_rate(pc.id) r ON true
  WHERE pc.kind = 'pos'
  ORDER BY pc.store_id, pc.created_at ASC, pc.id ASC
)
UPDATE public.courier_handover_orders ho
SET channel_id = sp.channel_id,
    commission_pct = sp.pct,
    commission_fixed = 0,
    commission_est = round(ho.card_amount * sp.pct / 100, 2)
FROM store_pos sp
WHERE ho.store_id = sp.store_id AND ho.method = 'card' AND ho.channel_id IS NULL;

WITH store_pos AS (
  SELECT DISTINCT ON (pc.store_id)
    pc.store_id,
    pc.id AS channel_id,
    COALESCE(r.pct, 0::numeric(5,2)) AS pct
  FROM public.payment_channels pc
  LEFT JOIN LATERAL public.payment_channel_rate(pc.id) r ON true
  WHERE pc.kind = 'pos'
  ORDER BY pc.store_id, pc.created_at ASC, pc.id ASC
)
UPDATE public.counter_debt_entries e
SET channel_id = sp.channel_id,
    commission_pct = sp.pct,
    commission_fixed = 0,
    commission_est = round(e.amount * sp.pct / 100, 2)
FROM store_pos sp
WHERE e.store_id = sp.store_id AND e.kind = 'repayment' AND e.method = 'card' AND e.channel_id IS NULL;

WITH store_pos AS (
  SELECT DISTINCT ON (pc.store_id)
    pc.store_id,
    pc.id AS channel_id
  FROM public.payment_channels pc
  WHERE pc.kind = 'pos'
  ORDER BY pc.store_id, pc.created_at ASC, pc.id ASC
)
UPDATE public.customer_return_refunds rf
SET channel_id = sp.channel_id,
    commission_reversed = 0
FROM store_pos sp
WHERE rf.store_id = sp.store_id AND rf.method = 'card' AND rf.channel_id IS NULL;

WITH store_pos AS (
  SELECT DISTINCT ON (pc.store_id)
    pc.store_id,
    pc.id AS channel_id
  FROM public.payment_channels pc
  WHERE pc.kind = 'pos'
  ORDER BY pc.store_id, pc.created_at ASC, pc.id ASC
)
UPDATE public.bank_payouts bp
SET channel_id = sp.channel_id
FROM store_pos sp
WHERE bp.store_id = sp.store_id AND bp.kind = 'payout' AND bp.channel_id IS NULL;

ALTER TABLE public.counter_sale_payments ENABLE TRIGGER counter_sale_payments_no_update_delete;
ALTER TABLE public.pickup_payments ENABLE TRIGGER trg_pickup_payments_append_only;
ALTER TABLE public.reservation_payments ENABLE TRIGGER trg_reservation_payments_append_only;
ALTER TABLE public.courier_handover_orders ENABLE TRIGGER trg_courier_handover_orders_guard;
ALTER TABLE public.counter_debt_entries ENABLE TRIGGER trg_counter_debt_entries_append_only;
ALTER TABLE public.customer_return_refunds ENABLE TRIGGER trg_customer_return_refunds_append_only;
ALTER TABLE public.bank_payouts ENABLE TRIGGER trg_bank_payouts_append_only;
