-- #506, #508: the dates an order was promised, and the customer's answer to "when". All nullable without a default:
-- existing orders keep NULL ("not asked"), no row is rewritten.
--   delivery_time_choice: 'asap' or 'date'. With 'date' both promised dates are the chosen day.
--   delivery_slot_start/end: a copy of the slot's hours, kept when the slot is changed or deleted.
-- Rollback: supabase/rollbacks/20261223090100_orders_schedule_columns.down.sql
ALTER TABLE public.orders
  ADD COLUMN promised_from date,
  ADD COLUMN promised_to date,
  ADD COLUMN delivery_time_choice text,
  ADD COLUMN delivery_slot_id uuid,
  ADD COLUMN delivery_slot_start time(0),
  ADD COLUMN delivery_slot_end time(0),
  ADD CONSTRAINT chk_orders_promised CHECK (
    (promised_from IS NULL) = (promised_to IS NULL) AND (promised_from IS NULL OR promised_to >= promised_from)),
  ADD CONSTRAINT chk_orders_time_choice CHECK (delivery_time_choice IN ('asap', 'date')),
  ADD CONSTRAINT chk_orders_chosen_day CHECK (
    delivery_time_choice IS DISTINCT FROM 'date' OR (promised_from IS NOT NULL AND promised_from = promised_to)),
  ADD CONSTRAINT chk_orders_slot CHECK (
    (delivery_slot_start IS NULL) = (delivery_slot_end IS NULL)
    AND (delivery_slot_id IS NULL OR delivery_slot_start IS NOT NULL)
    AND (delivery_slot_start IS NULL OR delivery_time_choice IS NOT DISTINCT FROM 'date')),
  ADD CONSTRAINT orders_delivery_slot_id_fkey FOREIGN KEY (store_id, delivery_slot_id)
    REFERENCES public.delivery_slots(store_id, id) ON DELETE SET NULL (delivery_slot_id);

CREATE INDEX idx_orders_delivery_slot ON public.orders (store_id, delivery_slot_id, promised_from)
  WHERE delivery_slot_id IS NOT NULL;
