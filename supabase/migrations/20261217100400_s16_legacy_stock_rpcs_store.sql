-- S16 launch gate, isolation review finding D4 (docs/archive/audits/s16-isolation-review.md).
-- The legacy stock writers resolve their id (a variant id, or a product id for its default variant) in every
-- store. The API calls them through the service-role client, where RLS does not apply: the write guard stopped
-- the writes, but a foreign id answered differently from an unknown one ("Variant not found" against an FK or
-- guard error), so a caller could learn that another store's id exists. The lookups now only see the request
-- store's variants (current_store_id(); no filter when there is no store, as for platform calls), so a foreign
-- id is "not found" like an unknown one. set_product_stock_safe calls set_variant_stock_safe and needs no change.
-- Bodies are the current definitions (latest: 20261206160000 search_path pin; grants from 20261213171000 are
-- kept by CREATE OR REPLACE); only the store condition is new. No rows change.

-- decrement_stock_safe
CREATE OR REPLACE FUNCTION public.decrement_stock_safe(p_product_id uuid, p_qty numeric, p_actor_id uuid DEFAULT NULL::uuid, p_reference_id text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_variant_id uuid;
BEGIN
  SELECT id INTO v_variant_id FROM public.product_variants WHERE id = p_product_id
    AND (store_id = (SELECT public.current_store_id()) OR (SELECT public.current_store_id()) IS NULL);
  IF v_variant_id IS NULL THEN
    SELECT id INTO v_variant_id FROM public.product_variants WHERE product_id = p_product_id AND is_default = true
    AND (store_id = (SELECT public.current_store_id()) OR (SELECT public.current_store_id()) IS NULL) LIMIT 1;
  END IF;

  IF v_variant_id IS NULL THEN
    RAISE EXCEPTION 'Variant not found for identifier %', p_product_id USING ERRCODE = 'ST002';
  END IF;

  INSERT INTO public.stock_movements (
    variant_id, quantity_delta, reason, reference_type, reference_id, actor_id
  ) VALUES (
    v_variant_id, -p_qty, 'online_sale', 'order', p_reference_id, p_actor_id
  );
END;
$function$;

-- increment_stock
CREATE OR REPLACE FUNCTION public.increment_stock(p_product_id uuid, p_qty numeric, p_actor_id uuid DEFAULT NULL::uuid, p_reference_id text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_variant_id uuid;
BEGIN
  SELECT id INTO v_variant_id FROM public.product_variants WHERE id = p_product_id
    AND (store_id = (SELECT public.current_store_id()) OR (SELECT public.current_store_id()) IS NULL);
  IF v_variant_id IS NULL THEN
    SELECT id INTO v_variant_id FROM public.product_variants WHERE product_id = p_product_id AND is_default = true
    AND (store_id = (SELECT public.current_store_id()) OR (SELECT public.current_store_id()) IS NULL) LIMIT 1;
  END IF;

  IF v_variant_id IS NULL THEN
    RAISE EXCEPTION 'Variant not found for identifier %', p_product_id USING ERRCODE = 'ST002';
  END IF;

  INSERT INTO public.stock_movements (
    variant_id, quantity_delta, reason, reference_type, reference_id, actor_id
  ) VALUES (
    v_variant_id, p_qty, 'customer_return', 'order', p_reference_id, p_actor_id
  );
END;
$function$;

-- set_variant_stock_safe
CREATE OR REPLACE FUNCTION public.set_variant_stock_safe(p_variant_id uuid, p_target_stock numeric, p_actor_id uuid DEFAULT NULL::uuid, p_reason text DEFAULT 'manual_adjustment'::text, p_note text DEFAULT NULL::text)
 RETURNS numeric
 LANGUAGE plpgsql
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_variant_id uuid;
  v_current_on_hand numeric;
  v_delta numeric;
  v_reason text;
  v_resulting_on_hand numeric;
BEGIN
  IF p_target_stock < 0 THEN
    RAISE EXCEPTION 'Target stock cannot be negative' USING ERRCODE = 'ST001';
  END IF;

  SELECT id, on_hand INTO v_variant_id, v_current_on_hand
  FROM public.product_variants
  WHERE id = p_variant_id
    AND (store_id = (SELECT public.current_store_id()) OR (SELECT public.current_store_id()) IS NULL)
  FOR UPDATE;

  IF v_variant_id IS NULL THEN
    SELECT id, on_hand INTO v_variant_id, v_current_on_hand
    FROM public.product_variants
    WHERE product_id = p_variant_id AND is_default = true
      AND (store_id = (SELECT public.current_store_id()) OR (SELECT public.current_store_id()) IS NULL)
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF v_variant_id IS NULL THEN
    RAISE EXCEPTION 'Variant not found for identifier %', p_variant_id USING ERRCODE = 'ST002';
  END IF;

  v_delta := p_target_stock - v_current_on_hand;

  IF v_delta <> 0 THEN
    v_reason := COALESCE(p_reason, CASE WHEN v_delta > 0 THEN 'manual_adjustment' ELSE 'damage_write_off' END);
    INSERT INTO public.stock_movements (
      variant_id, quantity_delta, reason, reference_type, actor_id, note
    ) VALUES (
      v_variant_id, v_delta, v_reason::stock_movement_reason, 'manual', p_actor_id, COALESCE(p_note, 'Stock adjustment to ' || p_target_stock)
    );
  END IF;

  SELECT on_hand INTO v_resulting_on_hand
  FROM public.product_variants
  WHERE id = v_variant_id;

  RETURN v_resulting_on_hand;
END;
$function$;
