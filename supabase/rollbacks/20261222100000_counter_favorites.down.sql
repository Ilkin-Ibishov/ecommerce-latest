-- Rollback of 20261222100000_counter_favorites.sql. Plain SQL, not applied by any tool.
-- Roll the till and the API back first. Only the favourites lists are lost.
DROP TABLE public.counter_favorites;
DROP FUNCTION public.trg_counter_favorites_limit();
