-- Rollback for 20261221170000_payment_channels_tables.sql
DROP FUNCTION IF EXISTS public.payment_channel_rate(uuid);
DROP TABLE IF EXISTS public.payment_channel_rates;
DROP TABLE IF EXISTS public.payment_channels;
DROP FUNCTION IF EXISTS public.trg_payment_channel_rates_validate();
DROP FUNCTION IF EXISTS public.trg_payment_channels_cascade_inactive();
DROP FUNCTION IF EXISTS public.trg_payment_channels_validate();
