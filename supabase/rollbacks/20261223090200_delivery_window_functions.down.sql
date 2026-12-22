-- Rollback of 20261223090200_delivery_window_functions.sql. Plain SQL, not applied by any tool.
-- Nothing stored is lost.
DROP FUNCTION public.delivery_day_options(uuid);
DROP FUNCTION public.delivery_method_windows();
DROP FUNCTION public.compute_delivery_window(uuid, uuid, timestamptz);
DROP FUNCTION public.delivery_slot_taken(uuid, uuid, date);
DROP FUNCTION public.is_delivery_working_day(uuid, date);
DROP FUNCTION public.delivery_working_weekdays(uuid);
DROP FUNCTION public.delivery_cutoff_time(uuid);
