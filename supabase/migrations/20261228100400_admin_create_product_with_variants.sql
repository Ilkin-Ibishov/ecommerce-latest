-- #785 (US-3 of #754): POST /admin/products with an option matrix writes in one transaction. Before, the route
-- called admin_save_product and then made a chain of separate inserts, so a failure halfway left a half-built
-- product with partial opening stock. The API validates the matrix first and sends it normalised:
--   p_option_types: [{ "name": text, "values": [text, ...] }, ...]
--   p_variants: [{ "sku", "barcode", "barcode_source", "price", "cost_price", "cost_is_free", "stock",
--                  "unit_of_measure", "track_stock", "option_value_indexes": [int per option type] }, ...]
-- Row 1 is the default variant that admin_save_product creates from p_payload; rows 2.. are new variants.
-- Adds a function only: applies to an empty database and to one with rows.

CREATE FUNCTION public.admin_create_product_with_variants(
  p_actor_id uuid, p_payload jsonb, p_option_types jsonb, p_variants jsonb
)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_id uuid;
  v_store uuid;
  v_var_id uuid;
  v_type_id uuid;
  v_ot record;
  v_row record;
  v_v jsonb;
  v_uom text;
  v_stock numeric;
  v_linked integer;
BEGIN
  v_id := public.admin_save_product(NULL, p_actor_id, p_payload);

  SELECT pv.id, pv.store_id INTO v_var_id, v_store
  FROM public.product_variants AS pv
  WHERE pv.product_id = v_id AND pv.is_default;

  FOR v_ot IN
    SELECT t.value AS ot, t.ordinality AS ord
    FROM jsonb_array_elements(p_option_types) WITH ORDINALITY AS t
  LOOP
    INSERT INTO public.product_option_types (store_id, product_id, name, sort_order)
    VALUES (v_store, v_id, v_ot.ot->>'name', v_ot.ord - 1)
    RETURNING id INTO v_type_id;

    INSERT INTO public.product_option_values (store_id, option_type_id, value, sort_order)
    SELECT v_store, v_type_id, x.value, x.ordinality - 1
    FROM jsonb_array_elements_text(v_ot.ot->'values') WITH ORDINALITY AS x;
  END LOOP;

  FOR v_row IN
    SELECT r.value AS v, r.ordinality AS ord
    FROM jsonb_array_elements(p_variants) WITH ORDINALITY AS r
  LOOP
    v_v := v_row.v;
    v_uom := COALESCE(NULLIF(trim(v_v->>'unit_of_measure'), ''), 'pcs');
    IF v_row.ord > 1 THEN
      INSERT INTO public.product_variants (
        store_id, product_id, sku, price, on_hand, unit_of_measure, track_stock, is_default, sort_order
      ) VALUES (
        v_store, v_id, NULLIF(trim(v_v->>'sku'), ''), (v_v->>'price')::numeric, 0, v_uom,
        COALESCE((v_v->>'track_stock')::boolean, true), false, v_row.ord - 1
      )
      RETURNING id INTO v_var_id;

      IF NULLIF(trim(v_v->>'barcode'), '') IS NOT NULL THEN
        INSERT INTO public.variant_barcodes (store_id, variant_id, barcode, source, is_primary, pack_quantity, pack_unit)
        VALUES (v_store, v_var_id, trim(v_v->>'barcode'), COALESCE(v_v->>'barcode_source', 'manufacturer'), true, 1, v_uom);
      END IF;

      PERFORM public.set_opening_cost(v_var_id, (v_v->>'cost_price')::numeric, COALESCE((v_v->>'cost_is_free')::boolean, false));
    ELSE
      SELECT pv.id INTO v_var_id
      FROM public.product_variants AS pv
      WHERE pv.product_id = v_id AND pv.is_default;
    END IF;

    INSERT INTO public.variant_option_values (store_id, variant_id, option_value_id)
    SELECT v_store, v_var_id, pov.id
    FROM jsonb_array_elements_text(v_v->'option_value_indexes') WITH ORDINALITY AS i(idx, type_ord)
    JOIN public.product_option_types AS pot
      ON pot.store_id = v_store AND pot.product_id = v_id AND pot.sort_order = i.type_ord - 1
    JOIN public.product_option_values AS pov
      ON pov.store_id = v_store AND pov.option_type_id = pot.id AND pov.sort_order = i.idx::integer;
    GET DIAGNOSTICS v_linked = ROW_COUNT;
    IF v_linked <> jsonb_array_length(p_option_types) THEN
      RAISE EXCEPTION 'Variant row % does not select one value per option', v_row.ord USING ERRCODE = '22023';
    END IF;

    -- Opening stock after the variant's cost exists (the cost engine refuses stock in without one).
    v_stock := COALESCE((v_v->>'stock')::numeric, 0);
    IF COALESCE((v_v->>'track_stock')::boolean, true) AND v_stock > 0 THEN
      INSERT INTO public.stock_movements (store_id, variant_id, quantity_delta, reason, reference_type, actor_id, note)
      VALUES (v_store, v_var_id, v_stock, 'opening_balance'::public.stock_movement_reason, 'manual', p_actor_id,
              'Initial product creation opening balance');
    END IF;
  END LOOP;

  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_create_product_with_variants(uuid, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_create_product_with_variants(uuid, jsonb, jsonb, jsonb) TO service_role, store_api;
