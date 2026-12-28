-- #785: PATCH /admin/variants/:id writes in one transaction. Before, the route made 5–7 separate writes (variant
-- row, default switch, barcodes, option values, product sync, cost), so a failure midway left a half-edited variant.
-- The route still checks permissions and validates input (option values, barcode conflict) first, then calls this.
-- p_patch keys, each optional: sku, price, unit_of_measure, track_stock, low_stock_threshold, sort_order,
-- is_default (true only), barcode (null clears the primary), barcode_source, pack_quantity, pack_unit, option_value_ids (validated
-- by the API), cost_price, cost_is_free, cost_note. products.price/sku follow through trg_product_variants_sync_product.
-- Adds a function only: applies to an empty database and to one with rows.

CREATE FUNCTION public.admin_update_variant(p_variant_id uuid, p_actor_id uuid, p_patch jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid;
  v_barcode text;
  v_pack_qty numeric;
  v_pack_unit text;
  v_ids uuid[];
  v_cost numeric;
  v_is_free boolean;
  v_cur_cost numeric;
  v_opening numeric;
  v_has_cost boolean;
  v_cost_set boolean := false;
BEGIN
  PERFORM public.assert_row_in_store('product_variants', p_variant_id);

  SELECT pv.store_id INTO v_store
  FROM public.product_variants AS pv
  WHERE pv.id = p_variant_id
  FOR UPDATE;
  IF v_store IS NULL THEN
    RAISE EXCEPTION 'Variant % not found', p_variant_id USING ERRCODE = 'ST002';
  END IF;

  IF p_patch ?| ARRAY['sku', 'price', 'unit_of_measure', 'track_stock', 'low_stock_threshold', 'sort_order'] THEN
    UPDATE public.product_variants AS pv
    SET sku = CASE WHEN p_patch ? 'sku' THEN NULLIF(trim(p_patch->>'sku'), '') ELSE pv.sku END,
        price = CASE WHEN p_patch ? 'price' THEN (p_patch->>'price')::numeric ELSE pv.price END,
        unit_of_measure = CASE WHEN p_patch ? 'unit_of_measure' THEN p_patch->>'unit_of_measure' ELSE pv.unit_of_measure END,
        track_stock = CASE WHEN p_patch ? 'track_stock' THEN (p_patch->>'track_stock')::boolean ELSE pv.track_stock END,
        low_stock_threshold = CASE WHEN p_patch ? 'low_stock_threshold' THEN (p_patch->>'low_stock_threshold')::numeric
                                   ELSE pv.low_stock_threshold END,
        sort_order = CASE WHEN p_patch ? 'sort_order' THEN (p_patch->>'sort_order')::integer ELSE pv.sort_order END,
        updated_at = now()
    WHERE pv.store_id = v_store AND pv.id = p_variant_id;
  END IF;

  IF (p_patch->>'is_default')::boolean IS TRUE THEN
    PERFORM public.set_default_variant(p_variant_id);
  END IF;

  -- The primary barcode lives in variant_barcodes; trg_variant_barcodes_sync_mirror copies it to the variant row.
  IF p_patch ? 'barcode' THEN
    v_barcode := NULLIF(trim(p_patch->>'barcode'), '');
    IF v_barcode IS NULL THEN
      DELETE FROM public.variant_barcodes AS vb
      WHERE vb.store_id = v_store AND vb.variant_id = p_variant_id AND vb.is_primary;
    ELSE
      v_pack_qty := CASE WHEN (p_patch->>'pack_quantity')::numeric > 0 THEN (p_patch->>'pack_quantity')::numeric END;
      v_pack_unit := NULLIF(trim(p_patch->>'pack_unit'), '');
      UPDATE public.variant_barcodes AS vb
      SET is_primary = false
      WHERE vb.store_id = v_store AND vb.variant_id = p_variant_id AND vb.is_primary AND vb.barcode <> v_barcode;
      INSERT INTO public.variant_barcodes AS vb (store_id, variant_id, barcode, source, is_primary, pack_quantity, pack_unit)
      VALUES (v_store, p_variant_id, v_barcode,
              CASE WHEN p_patch->>'barcode_source' IN ('manufacturer', 'internal') THEN p_patch->>'barcode_source'
                   WHEN v_barcode ~ '^2[0-9]{12}$' THEN 'internal' ELSE 'manufacturer' END,
              true, COALESCE(v_pack_qty, 1), COALESCE(v_pack_unit, 'pcs'))
      ON CONFLICT (variant_id, barcode) DO UPDATE
        SET source = EXCLUDED.source,
            is_primary = true,
            pack_quantity = COALESCE(v_pack_qty, vb.pack_quantity),
            pack_unit = COALESCE(v_pack_unit, vb.pack_unit);
    END IF;
  END IF;

  IF jsonb_typeof(p_patch->'option_value_ids') = 'array' THEN
    SELECT COALESCE(array_agg(DISTINCT x.id::uuid), ARRAY[]::uuid[]) INTO v_ids
    FROM jsonb_array_elements_text(p_patch->'option_value_ids') AS x(id);
    INSERT INTO public.variant_option_values (store_id, variant_id, option_value_id)
    SELECT v_store, p_variant_id, i.id
    FROM unnest(v_ids) AS i(id)
    ON CONFLICT (variant_id, option_value_id) DO NOTHING;
    DELETE FROM public.variant_option_values AS vov
    WHERE vov.store_id = v_store AND vov.variant_id = p_variant_id AND vov.option_value_id <> ALL (v_ids);
  END IF;

  -- A changed cost is a correction (S3 AC7); a variant with no opening cost yet takes it as its opening cost (#315),
  -- unless stock already moved (ST062). An unchanged 2-decimal figure writes nothing.
  IF jsonb_typeof(p_patch->'cost_price') = 'number' THEN
    v_cost := (p_patch->>'cost_price')::numeric;
    v_is_free := v_cost = 0 AND (p_patch->>'cost_is_free')::boolean IS TRUE;
    SELECT vc.cost_price, vc.opening_cost, true INTO v_cur_cost, v_opening, v_has_cost
    FROM public.variant_costs AS vc
    WHERE vc.store_id = v_store AND vc.variant_id = p_variant_id;
    IF v_has_cost IS NOT TRUE OR v_opening IS NULL THEN
      BEGIN
        PERFORM public.set_opening_cost(p_variant_id, v_cost, v_is_free);
        v_cost_set := true;
      EXCEPTION WHEN SQLSTATE 'ST062' THEN
        v_cost_set := false;
      END;
    END IF;
    IF NOT v_cost_set AND NOT (v_has_cost IS TRUE AND v_cur_cost = round(v_cost, 2)) THEN
      PERFORM public.correct_variant_cost(
        p_variant_id, v_cost,
        COALESCE(NULLIF(trim(p_patch->>'cost_note'), ''), 'Cost edited in the product form'),
        p_actor_id, v_is_free
      );
    END IF;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_update_variant(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_variant(uuid, uuid, jsonb) TO service_role, store_api;
