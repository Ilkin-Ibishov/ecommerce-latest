-- STK-022: Monotonic sequence-backed default for stocktakes.stocktake_number (never collides with 6-digit ST-XXXXXX).

CREATE SEQUENCE public.stocktake_number_seq
  START WITH 1000001
  INCREMENT BY 1
  NO MINVALUE
  NO MAXVALUE
  CACHE 1;

ALTER TABLE public.stocktakes
  ALTER COLUMN stocktake_number SET DEFAULT ('ST-' || nextval('public.stocktake_number_seq')::text);

REVOKE ALL ON SEQUENCE public.stocktake_number_seq FROM PUBLIC, anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.stocktake_number_seq TO service_role;
