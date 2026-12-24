-- #658, rule 07 (Ilkin 2026-12-13, stock audit Q11): plan limits count the products a shop shows. An active product
-- counts; a hidden or archived product counts only while it still has stock (on hand above 0 in any variant), so
-- hiding frees a slot only for an item with no stock.
-- public.plan_product_count(store) is that count, in one place: the database's own limit check (below, and the
-- restore check in 20261224140300) and the API's usage count (lib/platform/plan-io.ts, store-hooks/quota-io.ts)
-- read it. SECURITY INVOKER, so a store_api caller counts only its own store (store_api_scope).
-- trg_enforce_product_plan_limit: same lock, limit and error (ST152) as 20261214100100_product_plan_limit.sql; only
-- the count changed, and a product created hidden or archived (no stock yet) takes no slot.
-- No data changes: the same on an empty database and on one with rows. Every product is active after
-- 20261224140000, so every count is the same as before until a product is hidden or archived.
-- Rollback: supabase/rollbacks/20261224140200_plan_limit_counts_shown_products.down.sql
CREATE FUNCTION public.plan_product_count(p_store_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT count(*)::integer
  FROM public.products p
  WHERE p.store_id = p_store_id
    AND (p.status = 'active'
         OR EXISTS (SELECT 1 FROM public.product_variants v
                    WHERE v.store_id = p.store_id AND v.product_id = p.id AND v.on_hand > 0))
$function$;

REVOKE ALL ON FUNCTION public.plan_product_count(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plan_product_count(uuid) TO service_role, store_api;

CREATE OR REPLACE FUNCTION public.trg_enforce_product_plan_limit() RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit integer;
  v_count integer;
BEGIN
  IF NEW.status <> 'active' THEN
    RETURN NEW;
  END IF;
  SELECT l.products INTO v_limit FROM public.store_plan_limits l WHERE l.store_id = NEW.store_id;
  IF v_limit IS NULL THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('plan_limit:products:' || NEW.store_id::text, 0));
  v_count := public.plan_product_count(NEW.store_id);
  IF v_count >= v_limit THEN
    RAISE EXCEPTION 'plan_limit_reached' USING ERRCODE = 'ST152', DETAIL = 'products';
  END IF;
  RETURN NEW;
END;
$$;
