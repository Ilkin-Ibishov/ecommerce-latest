-- S15 (#325): a new product is refused (ST152) when the store already has as many products as its plan allows.
-- The count runs after a per-store advisory lock, so a second create at the same moment waits for the first and
-- then counts it. The limit comes from store_plan_limits; no row or NULL means no limit.

CREATE FUNCTION public.trg_enforce_product_plan_limit() RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit integer;
  v_count integer;
BEGIN
  SELECT l.products INTO v_limit FROM public.store_plan_limits l WHERE l.store_id = NEW.store_id;
  IF v_limit IS NULL THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('plan_limit:products:' || NEW.store_id::text, 0));
  SELECT count(*) INTO v_count FROM public.products p WHERE p.store_id = NEW.store_id;
  IF v_count >= v_limit THEN
    RAISE EXCEPTION 'plan_limit_reached' USING ERRCODE = 'ST152', DETAIL = 'products';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_enforce_product_plan_limit() FROM PUBLIC, anon, authenticated;

-- Named to sort after trg_products_store_api_guard: Postgres runs BEFORE triggers by name, and a store_api write
-- naming another store must be refused by the guard before this trigger takes that store's lock.
CREATE TRIGGER trg_products_zz_plan_limit
  BEFORE INSERT ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_enforce_product_plan_limit();
