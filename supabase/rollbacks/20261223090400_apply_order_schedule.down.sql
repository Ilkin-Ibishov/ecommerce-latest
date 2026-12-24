-- Rollback of 20261223090400_apply_order_schedule.sql. Plain SQL, not applied by any tool.
-- Roll the two placement functions back first (20261223090500): they call it.
DROP FUNCTION public.apply_order_schedule(uuid, jsonb);
