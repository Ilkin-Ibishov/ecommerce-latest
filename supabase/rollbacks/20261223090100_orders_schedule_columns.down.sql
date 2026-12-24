-- Rollback of 20261223090100_orders_schedule_columns.sql. Plain SQL, not applied by any tool.
-- The promised dates, chosen days and hours of the orders placed meanwhile are lost: export them first. The index, the
-- CHECKs and the foreign key go with their columns.
ALTER TABLE public.orders
  DROP CONSTRAINT chk_orders_promised,
  DROP CONSTRAINT chk_orders_time_choice,
  DROP CONSTRAINT chk_orders_chosen_day,
  DROP CONSTRAINT chk_orders_slot,
  DROP COLUMN promised_from,
  DROP COLUMN promised_to,
  DROP COLUMN delivery_time_choice,
  DROP COLUMN delivery_slot_id,
  DROP COLUMN delivery_slot_start,
  DROP COLUMN delivery_slot_end;
