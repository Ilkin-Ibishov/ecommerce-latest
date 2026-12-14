-- #340: copying a gift box made a plain product with no parts. A copy now keeps the source's kind; a box copy gets
-- the same parts list and, like a new box, no opening cost (a box's cost comes from its batches). Everything else is
-- as in 20261213210630 (body re-created whole). Replaces a function only: the same on an empty database and on one
-- with rows.

CREATE OR REPLACE FUNCTION public.admin_duplicate_product(p_product_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_src public.products%ROWTYPE;
  v_new_id uuid;
  v_slug_suffix text;
  v_sku_suffix text;
  v_dup_sku text;
  v_var record;
  v_new_var_id uuid;
  v_var_sku text;
  v_var_count integer := 0;
  v_ot record;
  v_new_ot_id uuid;
  v_ov record;
  v_new_ov_id uuid;
  v_opt_val_map jsonb := '{}'::jsonb;
BEGIN
  PERFORM public.assert_row_in_store('products', p_product_id);
  SELECT * INTO v_src
  FROM public.products
  WHERE id = p_product_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found' USING ERRCODE = 'ST016';
  END IF;

  v_slug_suffix := to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSMS')
    || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
  v_sku_suffix := '-COPY-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  v_dup_sku := CASE
    WHEN v_src.sku IS NOT NULL AND v_src.sku <> '' THEN v_src.sku || v_sku_suffix
    ELSE NULL
  END;

  INSERT INTO public.products (
    store_id, kind, sku, slug, price, stock, is_featured, is_on_sale, is_deal_of_day, sort_order, brand, original_price
  ) VALUES (
    v_src.store_id,
    v_src.kind,
    v_dup_sku,
    v_src.slug || '-copy-' || v_slug_suffix,
    v_src.price,
    0,
    false,
    v_src.is_on_sale,
    false,
    v_src.sort_order,
    v_src.brand,
    v_src.original_price
  )
  RETURNING id INTO v_new_id;

  FOR v_ot IN
    SELECT * FROM public.product_option_types
    WHERE product_id = p_product_id
    ORDER BY sort_order ASC, name ASC
  LOOP
    INSERT INTO public.product_option_types (product_id, store_id, name, sort_order)
    VALUES (v_new_id, v_src.store_id, v_ot.name, v_ot.sort_order)
    RETURNING id INTO v_new_ot_id;

    FOR v_ov IN
      SELECT * FROM public.product_option_values
      WHERE option_type_id = v_ot.id
      ORDER BY sort_order ASC, value ASC
    LOOP
      INSERT INTO public.product_option_values (option_type_id, store_id, value, sort_order)
      VALUES (v_new_ot_id, v_src.store_id, v_ov.value, v_ov.sort_order)
      RETURNING id INTO v_new_ov_id;

      v_opt_val_map := jsonb_set(v_opt_val_map, ARRAY[v_ov.id::text], to_jsonb(v_new_ov_id::text));
    END LOOP;
  END LOOP;

  FOR v_var IN
    SELECT pv.*, COALESCE(vc.avg_cost, vc.cost_price) AS src_cost, COALESCE(vc.cost_is_free, false) AS src_free
    FROM public.product_variants pv
    LEFT JOIN public.variant_costs vc ON vc.variant_id = pv.id
    WHERE pv.product_id = p_product_id
    ORDER BY pv.sort_order ASC, pv.created_at ASC, pv.id ASC
  LOOP
    v_var_count := v_var_count + 1;
    v_var_sku := CASE
      WHEN v_var.sku IS NULL OR v_var.sku = '' THEN NULL
      WHEN v_var.sku = v_src.sku THEN v_dup_sku
      ELSE v_var.sku || '-COPY-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))
    END;

    INSERT INTO public.product_variants (
      product_id, store_id, sku, barcode, price, unit_of_measure, track_stock, low_stock_threshold, is_default, sort_order
    ) VALUES (
      v_new_id,
      v_src.store_id,
      v_var_sku,
      NULL,
      v_var.price,
      v_var.unit_of_measure,
      v_var.track_stock,
      v_var.low_stock_threshold,
      v_var.is_default,
      v_var.sort_order
    )
    RETURNING id INTO v_new_var_id;

    -- #315: the copy opens at the source's own average (4 decimals), with its free tick. A source with no
    -- cost, or 0 without the tick, gives no cost: the owner enters it on the edit page the copy opens on.
    IF v_src.kind <> 'bundle' AND v_var.src_cost IS NOT NULL AND NOT (v_var.src_cost = 0 AND v_var.track_stock AND NOT v_var.src_free) THEN
      PERFORM public.set_opening_cost(v_new_var_id, v_var.src_cost, v_var.src_free);
    END IF;

    INSERT INTO public.variant_option_values (variant_id, store_id, option_value_id)
    SELECT v_new_var_id, v_src.store_id, (v_opt_val_map->>(vov.option_value_id::text))::uuid
    FROM public.variant_option_values vov
    WHERE vov.variant_id = v_var.id
      AND v_opt_val_map ? (vov.option_value_id::text);
  END LOOP;

  IF v_var_count = 0 THEN
    INSERT INTO public.product_variants (
      product_id, store_id, sku, barcode, price, unit_of_measure, track_stock, is_default, sort_order
    ) VALUES (
      v_new_id, v_src.store_id, v_dup_sku, NULL, v_src.price, 'pcs', true, true, 0
    )
    RETURNING id INTO v_new_var_id;
    -- #315: no source variant, so no cost to copy; the owner enters it on the edit page.
  END IF;

  -- #340: a gift box copy is a box with the same parts list (it starts with no boxes, so the list is not locked).
  INSERT INTO public.bundle_parts (store_id, box_product_id, line_no, variant_id, quantity, returnable)
  SELECT v_src.store_id, v_new_id, bp.line_no, bp.variant_id, bp.quantity, bp.returnable
  FROM public.bundle_parts bp
  WHERE bp.box_product_id = p_product_id
  ORDER BY bp.line_no;

  INSERT INTO public.product_translations (product_id, store_id, lang_code, title, description)
  SELECT
    v_new_id,
    v_src.store_id,
    pt.lang_code,
    pt.title || CASE pt.lang_code
      WHEN 'az' THEN ' (nüsxə)'
      WHEN 'ru' THEN ' (копия)'
      ELSE ' (copy)'
    END,
    pt.description
  FROM public.product_translations pt
  WHERE pt.product_id = p_product_id;

  INSERT INTO public.product_images (product_id, store_id, url, alt_text, sort_order, source)
  SELECT v_new_id, v_src.store_id, pi.url, pi.alt_text, pi.sort_order, pi.source
  FROM public.product_images pi
  WHERE pi.product_id = p_product_id
  ORDER BY pi.sort_order ASC, pi.id ASC;

  INSERT INTO public.product_categories (product_id, store_id, category_id)
  SELECT v_new_id, v_src.store_id, pc.category_id
  FROM public.product_categories pc
  WHERE pc.product_id = p_product_id;

  INSERT INTO public.product_specs (product_id, store_id, spec_key, spec_value, sort_order)
  SELECT v_new_id, v_src.store_id, ps.spec_key, ps.spec_value, ps.sort_order
  FROM public.product_specs ps
  WHERE ps.product_id = p_product_id
  ORDER BY ps.sort_order ASC, ps.id ASC;

  RETURN v_new_id;
END;
$function$;

