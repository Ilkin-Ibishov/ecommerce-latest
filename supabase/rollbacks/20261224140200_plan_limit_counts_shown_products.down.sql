-- Rollback of 20261224140200_plan_limit_counts_shown_products.sql: the trigger function from 20261214100100_product_plan_limit.sql.
CREATE OR REPLACE FUNCTION public.trg_enforce_product_plan_limit() RETURNS trigger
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

DROP FUNCTION public.plan_product_count(uuid);
