-- Rollback of 20261223140000_delivery_slot_settings.sql. Plain SQL, not applied by any tool.
-- Roll back 20261223140200 and 20261223140100 first: their functions call these. Nothing stored is lost.
DROP FUNCTION public.delivery_slot_lead_minutes(uuid);
DROP FUNCTION public.delivery_slots_enabled(uuid);
