-- Rollback of 20261223090000_delivery_schedule_tables.sql. Plain SQL, not applied by any tool.
-- Run the rollbacks of the later delivery schedule migrations first. The closed days and the slots are lost.
DROP TABLE public.delivery_slots;
DROP TABLE public.delivery_closed_days;
