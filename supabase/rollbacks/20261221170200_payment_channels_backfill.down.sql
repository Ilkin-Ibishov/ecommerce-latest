-- Rollback for 20261221170200_payment_channels_backfill.sql
ALTER TABLE public.counter_sale_payments DISABLE TRIGGER counter_sale_payments_no_update_delete;
ALTER TABLE public.pickup_payments DISABLE TRIGGER trg_pickup_payments_append_only;
ALTER TABLE public.reservation_payments DISABLE TRIGGER trg_reservation_payments_append_only;
ALTER TABLE public.courier_handover_orders DISABLE TRIGGER trg_courier_handover_orders_guard;
ALTER TABLE public.counter_debt_entries DISABLE TRIGGER trg_counter_debt_entries_append_only;
ALTER TABLE public.customer_return_refunds DISABLE TRIGGER trg_customer_return_refunds_append_only;
ALTER TABLE public.bank_payouts DISABLE TRIGGER trg_bank_payouts_append_only;
ALTER TABLE public.payment_channel_rates DISABLE TRIGGER trg_payment_channel_rates_append_only;

UPDATE public.counter_sale_payments SET channel_id = NULL, commission_pct = NULL, commission_fixed = NULL, commission_est = NULL WHERE method = 'card';
UPDATE public.pickup_payments SET channel_id = NULL, commission_pct = NULL, commission_fixed = NULL, commission_est = NULL WHERE method = 'card';
UPDATE public.reservation_payments SET channel_id = NULL, commission_pct = NULL, commission_fixed = NULL, commission_est = NULL WHERE method = 'card';
UPDATE public.courier_handover_orders SET channel_id = NULL, commission_pct = NULL, commission_fixed = NULL, commission_est = NULL WHERE method = 'card';
UPDATE public.counter_debt_entries SET channel_id = NULL, commission_pct = NULL, commission_fixed = NULL, commission_est = NULL WHERE kind = 'repayment' AND method = 'card';
UPDATE public.customer_return_refunds SET channel_id = NULL, commission_reversed = 0 WHERE method = 'card';
UPDATE public.bank_payouts SET channel_id = NULL WHERE kind = 'payout';

DELETE FROM public.payment_channel_rates WHERE channel_id IN (SELECT id FROM public.payment_channels WHERE kind = 'pos' AND label = 'Kart terminalı');
DELETE FROM public.payment_channels WHERE kind = 'pos' AND label = 'Kart terminalı';
DELETE FROM public.payment_methods WHERE code = 'installment';

ALTER TABLE public.counter_sale_payments ENABLE TRIGGER counter_sale_payments_no_update_delete;
ALTER TABLE public.pickup_payments ENABLE TRIGGER trg_pickup_payments_append_only;
ALTER TABLE public.reservation_payments ENABLE TRIGGER trg_reservation_payments_append_only;
ALTER TABLE public.courier_handover_orders ENABLE TRIGGER trg_courier_handover_orders_guard;
ALTER TABLE public.counter_debt_entries ENABLE TRIGGER trg_counter_debt_entries_append_only;
ALTER TABLE public.customer_return_refunds ENABLE TRIGGER trg_customer_return_refunds_append_only;
ALTER TABLE public.bank_payouts ENABLE TRIGGER trg_bank_payouts_append_only;
ALTER TABLE public.payment_channel_rates ENABLE TRIGGER trg_payment_channel_rates_append_only;
