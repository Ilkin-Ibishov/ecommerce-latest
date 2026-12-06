-- Atomic create/update RPC for products and all child tables (API-007).
-- Stock on create starts at 0 and initial stock is recorded solely via stock_movements.
-- Update never touches products.stock or product_variants.on_hand directly.

CREATE OR REPLACE FUNCTION public.admin_save_product(
  p_product_id uuid,
  p_actor_id uuid,
  p_payload jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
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
$$;

REVOKE ALL ON FUNCTION public.admin_save_product(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_save_product(uuid, uuid, jsonb) TO service_role;
