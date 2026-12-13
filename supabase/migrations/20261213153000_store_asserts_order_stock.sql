-- Stock audit 2026-12-13, AR-18: SECURITY DEFINER stock functions read rows by id with no store check. Writes already
-- fail on the store write guard and the composite foreign keys, but the read came first: a call with another store's
-- id could lock that store's variant and return its stock level in the error text. Each function now starts with
-- assert_row_in_store / assert_rows_in_store (20261207210100), which refuse a row of another store (42501) when
-- the caller is store_api or service_role with a store header, and do nothing for other callers.
-- Bodies, SECURITY DEFINER, search_path and owners are copied from pg_get_functiondef after 20261213152000; only the
-- assert lines at the top of each body are new. Grants stay as they are. No data changes, so it applies the same way
-- to an empty database and to one with rows.
-- This file: decrement_order_stock.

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
  -- Stock audit AR-18: every id must belong to the caller's store before any row is read or locked.
  PERFORM public.assert_rows_in_store('product_variants', ARRAY(SELECT (e->>'variant_id')::uuid FROM jsonb_array_elements(COALESCE(p_lines, '[]'::jsonb)) e WHERE (e->>'variant_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'));
  PERFORM public.assert_rows_in_store('products', ARRAY(SELECT (e->>'variant_id')::uuid FROM jsonb_array_elements(COALESCE(p_lines, '[]'::jsonb)) e WHERE (e->>'variant_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'));
  PERFORM public.assert_row_in_store('orders', p_order_id);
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
        AND status = 'active';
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
