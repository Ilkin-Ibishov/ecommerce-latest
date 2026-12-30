-- Rollback of 20261229120000_counter_catalog.sql: the till's catalogue read. Nothing else depends on it in the database.
DROP FUNCTION public.counter_catalog();
