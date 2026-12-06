-- T2 PR 4b: row-ownership asserts, used by the SECURITY DEFINER admin RPCs that read or copy rows by id.
-- For a store_api caller they raise 42501 when the row belongs to another store. They do nothing for
-- other callers. A missing row is left to the RPC's own not-found handling.

CREATE FUNCTION public.assert_row_in_store(p_table text, p_id uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
declare
  v_store uuid;
begin
  if p_id is null or (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') is distinct from 'store_api' then
    return;
  end if;
  execute format('select store_id from public.%I where id = $1', p_table) into v_store using p_id;
  if v_store is not null and v_store is distinct from public.current_store_id() then
    raise exception 'row belongs to another store' using errcode = '42501';
  end if;
end;
$$;

CREATE FUNCTION public.assert_rows_in_store(p_table text, p_ids uuid[])
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
declare
  v_foreign boolean;
begin
  if p_ids is null or (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') is distinct from 'store_api' then
    return;
  end if;
  execute format('select exists (select 1 from public.%I where id = any($1) and store_id is distinct from $2)', p_table)
    into v_foreign using p_ids, public.current_store_id();
  if v_foreign then
    raise exception 'row belongs to another store' using errcode = '42501';
  end if;
end;
$$;

REVOKE ALL ON FUNCTION public.assert_row_in_store(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.assert_rows_in_store(text, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assert_row_in_store(text, uuid) TO service_role, store_api;
GRANT EXECUTE ON FUNCTION public.assert_rows_in_store(text, uuid[]) TO service_role, store_api;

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
    store_id, sku, slug, price, stock, is_featured, is_on_sale, is_deal_of_day, sort_order, brand, original_price
  ) VALUES (
    v_src.store_id,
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
    SELECT pv.*, COALESCE(vc.cost_price, 0) AS cost_price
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

    INSERT INTO public.variant_costs (variant_id, store_id, cost_price)
    VALUES (v_new_var_id, v_src.store_id, v_var.cost_price);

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

    INSERT INTO public.variant_costs (variant_id, store_id, cost_price)
    VALUES (v_new_var_id, v_src.store_id, 0);
  END IF;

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

CREATE OR REPLACE FUNCTION public.admin_save_bundle(p_bundle_id uuid, p_name text, p_bundle_price numeric, p_is_active boolean, p_actor_id uuid, p_lines jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_id uuid;
  v_store_id uuid;
BEGIN
  PERFORM public.assert_row_in_store('bundles', p_bundle_id);
  IF p_bundle_id IS NULL THEN
    INSERT INTO public.bundles (name, bundle_price, is_active, created_by)
    VALUES (p_name, p_bundle_price, COALESCE(p_is_active, true), p_actor_id)
    RETURNING id, store_id INTO v_id, v_store_id;
  ELSE
    UPDATE public.bundles
    SET name = p_name,
        bundle_price = p_bundle_price,
        is_active = COALESCE(p_is_active, true),
        updated_at = now()
    WHERE id = p_bundle_id
    RETURNING id, store_id INTO v_id, v_store_id;

    IF v_id IS NULL THEN
      RAISE EXCEPTION 'Bundle not found' USING ERRCODE = 'ST016';
    END IF;

    DELETE FROM public.bundle_lines WHERE bundle_id = v_id;
  END IF;

  INSERT INTO public.bundle_lines (bundle_id, store_id, variant_id, quantity)
  SELECT v_id, v_store_id, (line->>'variant_id')::uuid, (line->>'quantity')::integer
  FROM jsonb_array_elements(COALESCE(p_lines, '[]'::jsonb)) AS line;

  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_save_category(p_category_id uuid, p_slug text, p_icon_url text, p_parent_id uuid, p_translations jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_id uuid;
  v_store_id uuid;
BEGIN
  PERFORM public.assert_row_in_store('categories', p_category_id);
  PERFORM public.assert_row_in_store('categories', p_parent_id);
  IF p_category_id IS NOT NULL AND p_parent_id = p_category_id THEN
    RAISE EXCEPTION 'Category cannot be its own parent' USING ERRCODE = 'ST018';
  END IF;

  IF p_category_id IS NULL THEN
    INSERT INTO public.categories (slug, icon_url, parent_id)
    VALUES (p_slug, p_icon_url, p_parent_id)
    RETURNING id, store_id INTO v_id, v_store_id;
  ELSE
    UPDATE public.categories
    SET slug = p_slug,
        icon_url = p_icon_url,
        parent_id = p_parent_id
    WHERE id = p_category_id
    RETURNING id, store_id INTO v_id, v_store_id;

    IF v_id IS NULL THEN
      RAISE EXCEPTION 'Category not found' USING ERRCODE = 'ST016';
    END IF;

    DELETE FROM public.category_translations WHERE category_id = v_id;
  END IF;

  INSERT INTO public.category_translations (category_id, store_id, lang_code, title)
  SELECT v_id, v_store_id, tr->>'lang_code', tr->>'title'
  FROM jsonb_array_elements(COALESCE(p_translations, '[]'::jsonb)) AS tr;

  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_save_product(p_product_id uuid, p_actor_id uuid, p_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_id uuid;
  v_store_id uuid;
  v_default_var_id uuid;
  v_sku text;
  v_slug text;
  v_price numeric;
  v_is_featured boolean;
  v_is_on_sale boolean;
  v_is_deal_of_day boolean;
  v_sort_order integer;
  v_brand text;
  v_original_price numeric;
  v_cost_price numeric;
  v_opening_qty numeric;
BEGIN
  PERFORM public.assert_row_in_store('products', p_product_id);
  v_sku := CASE WHEN jsonb_typeof(p_payload->'sku') = 'string' THEN p_payload->>'sku' ELSE NULL END;
  v_slug := p_payload->>'slug';
  v_price := (p_payload->>'price')::numeric;
  v_is_featured := COALESCE(CASE WHEN jsonb_typeof(p_payload->'is_featured') = 'boolean' THEN (p_payload->>'is_featured')::boolean END, false);
  v_is_on_sale := COALESCE(CASE WHEN jsonb_typeof(p_payload->'is_on_sale') = 'boolean' THEN (p_payload->>'is_on_sale')::boolean END, false);
  v_is_deal_of_day := COALESCE(CASE WHEN jsonb_typeof(p_payload->'is_deal_of_day') = 'boolean' THEN (p_payload->>'is_deal_of_day')::boolean END, false);
  v_sort_order := COALESCE(CASE WHEN jsonb_typeof(p_payload->'sort_order') = 'number' THEN (p_payload->>'sort_order')::integer END, 0);
  v_brand := CASE WHEN jsonb_typeof(p_payload->'brand') = 'string' THEN p_payload->>'brand' ELSE NULL END;
  v_original_price := CASE WHEN jsonb_typeof(p_payload->'original_price') = 'number' THEN (p_payload->>'original_price')::numeric ELSE NULL END;
  v_cost_price := CASE
    WHEN jsonb_typeof(p_payload->'cost_price') = 'number' AND (p_payload->>'cost_price')::numeric >= 0
      THEN (p_payload->>'cost_price')::numeric
    ELSE 0
  END;

  IF p_product_id IS NULL THEN
    INSERT INTO public.products (
      sku, slug, price, stock, is_featured, is_on_sale, is_deal_of_day, sort_order, brand, original_price
    ) VALUES (
      v_sku, v_slug, v_price, 0, v_is_featured, v_is_on_sale, v_is_deal_of_day, v_sort_order, v_brand, v_original_price
    )
    RETURNING id, store_id INTO v_id, v_store_id;

    INSERT INTO public.product_variants (
      product_id, store_id, sku, price, unit_of_measure, track_stock, low_stock_threshold, is_default, sort_order
    ) VALUES (
      v_id,
      v_store_id,
      v_sku,
      v_price,
      COALESCE(NULLIF(p_payload->>'unit_of_measure', ''), 'pcs'),
      COALESCE(CASE WHEN jsonb_typeof(p_payload->'track_stock') = 'boolean' THEN (p_payload->>'track_stock')::boolean END, true),
      CASE
        WHEN jsonb_typeof(p_payload->'low_stock_threshold') = 'number' AND (p_payload->>'low_stock_threshold')::numeric >= 0
          THEN (p_payload->>'low_stock_threshold')::numeric
        ELSE NULL
      END,
      true,
      0
    )
    RETURNING id INTO v_default_var_id;

    INSERT INTO public.variant_costs (variant_id, store_id, cost_price)
    VALUES (v_default_var_id, v_store_id, v_cost_price);
  ELSE
    UPDATE public.products
    SET sku = v_sku,
        slug = v_slug,
        price = v_price,
        is_featured = v_is_featured,
        is_on_sale = v_is_on_sale,
        is_deal_of_day = v_is_deal_of_day,
        sort_order = v_sort_order,
        brand = v_brand,
        original_price = v_original_price
    WHERE id = p_product_id
    RETURNING id, store_id INTO v_id, v_store_id;

    IF v_id IS NULL THEN
      RAISE EXCEPTION 'Product not found' USING ERRCODE = 'ST016';
    END IF;

    SELECT pv.id INTO v_default_var_id
    FROM public.product_variants pv
    WHERE pv.product_id = v_id AND pv.is_default = true;

    IF v_default_var_id IS NOT NULL THEN
      IF (p_payload ? 'price') OR (p_payload ? 'sku') THEN
        UPDATE public.product_variants
        SET price = CASE WHEN p_payload ? 'price' THEN v_price ELSE price END,
            sku = CASE WHEN p_payload ? 'sku' THEN v_sku ELSE sku END,
            updated_at = now()
        WHERE id = v_default_var_id;
      END IF;

      IF jsonb_typeof(p_payload->'cost_price') = 'number' THEN
        INSERT INTO public.variant_costs (variant_id, store_id, cost_price)
        VALUES (v_default_var_id, v_store_id, v_cost_price)
        ON CONFLICT (variant_id) DO UPDATE
        SET cost_price = EXCLUDED.cost_price, updated_at = now();
      ELSE
        INSERT INTO public.variant_costs (variant_id, store_id, cost_price)
        VALUES (v_default_var_id, v_store_id, 0)
        ON CONFLICT (variant_id) DO NOTHING;
      END IF;
    END IF;

    IF p_payload ? 'translations' THEN
      DELETE FROM public.product_translations WHERE product_id = v_id;
    END IF;
    IF p_payload ? 'images' THEN
      DELETE FROM public.product_images WHERE product_id = v_id;
    END IF;
    IF p_payload ? 'category_ids' THEN
      DELETE FROM public.product_categories WHERE product_id = v_id;
    END IF;
    IF p_payload ? 'specs' THEN
      DELETE FROM public.product_specs WHERE product_id = v_id;
    END IF;
  END IF;

  IF (p_product_id IS NULL OR (p_payload ? 'translations')) AND jsonb_typeof(p_payload->'translations') = 'array' THEN
    INSERT INTO public.product_translations (product_id, store_id, lang_code, title, description)
    SELECT v_id, v_store_id, tr->>'lang_code', COALESCE(tr->>'title', ''), tr->>'description'
    FROM jsonb_array_elements(p_payload->'translations') AS tr;
  END IF;

  IF (p_product_id IS NULL OR (p_payload ? 'images')) AND jsonb_typeof(p_payload->'images') = 'array' THEN
    INSERT INTO public.product_images (product_id, store_id, url, alt_text, sort_order)
    SELECT v_id, v_store_id, img.val->>'url', img.val->>'alt_text', (img.ord - 1)::integer
    FROM jsonb_array_elements(p_payload->'images') WITH ORDINALITY AS img(val, ord);
  END IF;

  IF (p_product_id IS NULL OR (p_payload ? 'category_ids')) AND jsonb_typeof(p_payload->'category_ids') = 'array' THEN
    INSERT INTO public.product_categories (product_id, store_id, category_id)
    SELECT v_id, v_store_id, cid::uuid
    FROM jsonb_array_elements_text(p_payload->'category_ids') AS cid;
  END IF;

  IF (p_product_id IS NULL OR (p_payload ? 'specs')) AND jsonb_typeof(p_payload->'specs') = 'array' THEN
    INSERT INTO public.product_specs (product_id, store_id, spec_key, spec_value, sort_order)
    SELECT v_id, v_store_id, sp->>'spec_key', sp->>'spec_value', COALESCE((sp->>'sort_order')::integer, 0)
    FROM jsonb_array_elements(p_payload->'specs') AS sp;
  END IF;

  v_opening_qty := COALESCE(
    CASE WHEN jsonb_typeof(p_payload->'initial_quantity') = 'number' THEN (p_payload->>'initial_quantity')::numeric END,
    CASE WHEN jsonb_typeof(p_payload->'stock') = 'number' THEN (p_payload->>'stock')::numeric END,
    0
  );
  IF p_product_id IS NULL AND v_opening_qty > 0 THEN
    INSERT INTO public.stock_movements (
      store_id, variant_id, quantity_delta, reason, reference_type, actor_id, note
    ) VALUES (
      v_store_id,
      v_default_var_id,
      v_opening_qty,
      'opening_balance'::public.stock_movement_reason,
      'manual',
      p_actor_id,
      'Initial product creation opening balance'
    );
  END IF;

  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_reorder_brands(p_ids uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_expected_count integer;
  v_matched_count integer;
BEGIN
  PERFORM public.assert_rows_in_store('brand_entries', p_ids);
  IF p_ids IS NULL OR array_length(p_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'Brand ID list must not be empty' USING ERRCODE = 'ST018';
  END IF;

  IF (SELECT count(DISTINCT u) FROM unnest(p_ids) AS u) <> array_length(p_ids, 1) THEN
    RAISE EXCEPTION 'Duplicate brand IDs are not allowed' USING ERRCODE = 'ST018';
  END IF;

  PERFORM 1 FROM public.brand_entries ORDER BY id FOR UPDATE;

  SELECT count(*) INTO v_expected_count FROM public.brand_entries;
  SELECT count(*) INTO v_matched_count
  FROM public.brand_entries be
  WHERE be.id = ANY(p_ids);

  IF v_matched_count <> array_length(p_ids, 1) OR v_expected_count <> array_length(p_ids, 1) THEN
    RAISE EXCEPTION 'Brand IDs must match all existing brands' USING ERRCODE = 'ST018';
  END IF;

  UPDATE public.brand_entries AS be
  SET sort_order = ord.pos - 1,
      updated_at = now()
  FROM unnest(p_ids) WITH ORDINALITY AS ord(id, pos)
  WHERE be.id = ord.id;
END;
$function$;
