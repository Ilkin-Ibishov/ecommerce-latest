-- Stock audit 2026-12-13, AR-01: the allow_negative_stock flag was read with `site_settings LIMIT 1`.
-- Since 20261208140000 there is one site_settings row per store, so inside SECURITY DEFINER callers and for
-- service_role the trigger and decrement_order_stock read whichever store's row came first: one store turning
-- the flag on removed the on-hand floor for another. Both now read the flag of the movement's own store
-- (the trigger: NEW.store_id, which the (store_id, variant_id) foreign key ties to the variant's store;
-- decrement_order_stock: the order's store, or the caller's store when the order row is not there yet). decrement_order_stock also writes the order's store_id on the
-- movement it inserts, so the movement no longer depends on request.jwt.claims for its store.
-- Only that read changes. Bodies, SECURITY DEFINER and search_path are copied from pg_get_functiondef after
-- 20261208160000 (sources: 20261202090000_stock_settings_row_missing.sql + 20261206160000_pin_function_search_path.sql).
-- Applies the same way to an empty database and to one with rows: no data changes.

CREATE OR REPLACE FUNCTION public.trg_apply_stock_movement()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_new_stock numeric(12,3);
  v_allow_negative boolean := false;
  v_reserved numeric(12,3) := 0;
  v_track_stock boolean;
BEGIN
  SELECT track_stock INTO v_track_stock
  FROM public.product_variants
  WHERE id = NEW.variant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Variant not found: %', NEW.variant_id USING ERRCODE = 'ST002';
  END IF;
  IF NOT v_track_stock THEN
    RAISE EXCEPTION 'Stock movements cannot be created for non-tracked variant %', NEW.variant_id
      USING ERRCODE = 'ST030';
  END IF;
  v_allow_negative := COALESCE((SELECT ss.allow_negative_stock FROM public.site_settings ss WHERE ss.store_id = NEW.store_id), false);
  IF NEW.reason = 'online_sale' AND NOT v_allow_negative THEN
    SELECT COALESCE(SUM(quantity), 0) INTO v_reserved
    FROM public.reservations
    WHERE variant_id = NEW.variant_id
      AND status = 'active'
      AND (expires_at IS NULL OR expires_at > now());
    IF (SELECT on_hand FROM public.product_variants WHERE id = NEW.variant_id) + NEW.quantity_delta < v_reserved THEN
      RAISE EXCEPTION 'Insufficient available stock for variant % (available: %, requested: %)',
        NEW.variant_id,
        GREATEST(0, (SELECT on_hand FROM public.product_variants WHERE id = NEW.variant_id) - v_reserved),
        -NEW.quantity_delta
        USING ERRCODE = 'ST014';
    END IF;
  END IF;
  IF v_allow_negative THEN
    UPDATE public.product_variants
    SET on_hand = on_hand + NEW.quantity_delta,
        updated_at = now()
    WHERE id = NEW.variant_id
    RETURNING on_hand INTO v_new_stock;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Variant not found: %', NEW.variant_id USING ERRCODE = 'ST002';
    END IF;
    IF v_new_stock < 0 THEN
      NEW.negative_stock_override := true;
    END IF;
  ELSE
    UPDATE public.product_variants
    SET on_hand = on_hand + NEW.quantity_delta,
        updated_at = now()
    WHERE id = NEW.variant_id AND (on_hand + NEW.quantity_delta) >= 0
    RETURNING on_hand INTO v_new_stock;
    IF NOT FOUND THEN
      IF NOT EXISTS (SELECT 1 FROM public.product_variants WHERE id = NEW.variant_id) THEN
        RAISE EXCEPTION 'Variant not found: %', NEW.variant_id USING ERRCODE = 'ST002';
      ELSE
        RAISE EXCEPTION 'Insufficient stock for variant %', NEW.variant_id USING ERRCODE = 'ST001';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.decrement_order_stock(p_order_id uuid, p_lines jsonb, p_actor_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_line jsonb;
  v_variant_id uuid;
  v_qty numeric;
  v_reserved numeric;
  v_available numeric;
  v_allow_negative boolean := false;
  v_track_stock boolean;
  v_rec record;
  v_store_id uuid;
BEGIN
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_lines) elem
    WHERE COALESCE(
      (SELECT pv.id FROM public.product_variants pv WHERE pv.id = (elem->>'variant_id')::uuid),
      (SELECT pv.id FROM public.product_variants pv WHERE pv.product_id = (elem->>'variant_id')::uuid AND pv.is_default = true LIMIT 1)
    ) IS NULL
  ) THEN
    RAISE EXCEPTION 'Variant not found' USING ERRCODE = 'ST002';
  END IF;
  SELECT o.store_id INTO v_store_id FROM public.orders o WHERE o.id = p_order_id;
  v_store_id := COALESCE(v_store_id, public.default_store_id());
  v_allow_negative := COALESCE(
    (SELECT ss.allow_negative_stock FROM public.site_settings ss WHERE ss.store_id = v_store_id), false);
  FOR v_rec IN
    WITH aggregated AS (
      SELECT
        COALESCE(
          (SELECT pv.id FROM public.product_variants pv WHERE pv.id = (elem->>'variant_id')::uuid),
          (SELECT pv.id FROM public.product_variants pv WHERE pv.product_id = (elem->>'variant_id')::uuid AND pv.is_default = true LIMIT 1)
        ) AS variant_id,
        SUM((elem->>'quantity')::numeric) AS req_qty
      FROM jsonb_array_elements(p_lines) elem
      GROUP BY 1
    )
    SELECT agg.variant_id, agg.req_qty, pv.on_hand, pv.track_stock
    FROM aggregated agg
    JOIN public.product_variants pv ON pv.id = agg.variant_id
    ORDER BY pv.id ASC
    FOR UPDATE OF pv
  LOOP
    IF v_rec.track_stock THEN
      SELECT COALESCE(SUM(quantity), 0) INTO v_reserved
      FROM public.reservations
      WHERE variant_id = v_rec.variant_id
        AND status = 'active'
        AND (expires_at IS NULL OR expires_at > now());
      v_available := v_rec.on_hand - v_reserved;
      IF NOT v_allow_negative AND v_available < v_rec.req_qty THEN
        RAISE EXCEPTION 'Insufficient available stock for variant % (available: %, requested: %)',
          v_rec.variant_id, GREATEST(0, v_available), v_rec.req_qty USING ERRCODE = 'ST014';
      END IF;
    END IF;
  END LOOP;
  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_variant_id := COALESCE(
      (SELECT pv.id FROM public.product_variants pv WHERE pv.id = (v_line->>'variant_id')::uuid),
      (SELECT pv.id FROM public.product_variants pv WHERE pv.product_id = (v_line->>'variant_id')::uuid AND pv.is_default = true LIMIT 1)
    );
    v_qty := (v_line->>'quantity')::numeric;
    SELECT track_stock INTO v_track_stock FROM public.product_variants WHERE id = v_variant_id;
    IF v_track_stock THEN
      INSERT INTO public.stock_movements (
        variant_id, quantity_delta, reason, reference_type, reference_id, actor_id, store_id
      ) VALUES (
        v_variant_id, -v_qty, 'online_sale', 'order', p_order_id::text, p_actor_id,
        v_store_id
      );
    END IF;
  END LOOP;
  FOR v_variant_id IN
    SELECT DISTINCT sm.variant_id FROM public.stock_movements sm
    WHERE sm.reference_type = 'order' AND sm.reference_id = p_order_id::text AND sm.posting_date = now()
  LOOP
    PERFORM public.recompute_variant_cost(v_variant_id, now());
  END LOOP;
END;
$function$;
