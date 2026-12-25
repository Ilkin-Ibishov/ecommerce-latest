-- #578: the till's favourites. One list per store, at most 5 products, shown in the order they were added.
-- A product leaves the list when it is deleted (ON DELETE CASCADE). Read and written only by the API.
-- New and empty table: the same on an empty database and on one with rows.
-- Rollback: supabase/rollbacks/20261222100000_counter_favorites.down.sql
CREATE TABLE public.counter_favorites (
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  product_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT counter_favorites_pkey PRIMARY KEY (store_id, product_id),
  CONSTRAINT counter_favorites_product_fkey FOREIGN KEY (store_id, product_id)
    REFERENCES public.products(store_id, id) ON DELETE CASCADE
);

ALTER TABLE public.counter_favorites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.counter_favorites FROM anon, authenticated, store_api;
GRANT SELECT, INSERT, DELETE ON TABLE public.counter_favorites TO store_api;
GRANT ALL ON TABLE public.counter_favorites TO service_role;
CREATE POLICY store_api_scope ON public.counter_favorites
  FOR ALL TO store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.counter_favorites AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_counter_favorites_guard_store_id BEFORE UPDATE ON public.counter_favorites
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_counter_favorites_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.counter_favorites
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

-- The limit holds for two people adding at the same moment: the lock makes the second insert wait and count again.
CREATE FUNCTION public.trg_counter_favorites_limit()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('counter_favorites:' || NEW.store_id::text, 0));
  IF (SELECT count(*) FROM public.counter_favorites f
      WHERE f.store_id = NEW.store_id AND f.product_id <> NEW.product_id) >= 5 THEN
    RAISE EXCEPTION 'counter favourites are full' USING ERRCODE = 'ST098';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_counter_favorites_limit() FROM PUBLIC, anon, authenticated, store_api;
CREATE TRIGGER trg_counter_favorites_zz_limit BEFORE INSERT ON public.counter_favorites
  FOR EACH ROW EXECUTE FUNCTION public.trg_counter_favorites_limit();
