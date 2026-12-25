-- Till product search in one database call. GET /admin/counter/lookup made four trips to the database one after another
-- (barcode, name and SKU, variants, details); this function does the same work in one and returns the route's answer.
-- Reads only the request's store (default_store_id()), changes no data: the same on an empty database and on one with rows.
-- Exactly one of p_query and p_product_id is given; the route checks it.
--   matched_by 'product': every variant of one product (a till favourite, #578), no limit.
--   matched_by 'barcode': the variant of an exact barcode, with its pack quantity (a barcode is unique in a store).
--   matched_by 'search':  otherwise at most 20 variants whose SKU, or one of the product's titles, holds every typed word.
-- New in a search, and so on every screen that uses this route:
--   * capitals and Azerbaijani letters do not matter: "qiz qalasi" and "QIZ QALASI" find "Qız Qalası";
--   * the words may stand apart and in any order: "kişi dəsti" finds "Klassik Kişi Saat Dəsti";
--   * one fixed order (exact SKU first, then title), so the list keeps its place between two equal searches.
-- Rollback: supabase/rollbacks/20261222110000_counter_lookup.down.sql
CREATE FUNCTION public.counter_lookup(p_query text DEFAULT NULL, p_product_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  -- Letters folded before lower(), so I, İ, ı and i are one letter in any database locale.
  c_from CONSTANT text := 'ƏəIİıŞşÇçÖöÜüĞğЁё';
  c_to   CONSTANT text := 'eeiiissccoouuggее';
  v_folded text;
  v_patterns text[];
  v_matched text := 'product';
  v_ids uuid[];
  v_packs numeric[];
  v_items jsonb;
BEGIN
  IF p_product_id IS NOT NULL THEN
    SELECT array_agg(v.id ORDER BY v.sort_order, v.id) INTO v_ids
    FROM public.product_variants v
    WHERE v.store_id = v_store AND v.product_id = p_product_id;
  ELSE
    v_matched := 'barcode';
    SELECT array_agg(b.variant_id ORDER BY pv.sort_order, pv.id), array_agg(b.pack_quantity ORDER BY pv.sort_order, pv.id)
    INTO v_ids, v_packs
    FROM public.variant_barcodes b
    JOIN public.product_variants pv ON pv.store_id = b.store_id AND pv.id = b.variant_id
    WHERE b.store_id = v_store AND b.barcode = p_query;

    IF v_ids IS NULL THEN
      v_matched := 'search';
      -- What the cashier typed matches literally: LIKE's own signs are escaped.
      v_folded := lower(translate(p_query, c_from, c_to));
      SELECT array_agg('%' || w || '%') INTO v_patterns
      FROM regexp_split_to_table(regexp_replace(v_folded, '([\\%_])', '\\\1', 'g'), '\s+') w;
      SELECT array_agg(f.id ORDER BY f.rn) INTO v_ids
      FROM (
        SELECT v.id, row_number() OVER (ORDER BY (lower(translate(v.sku, c_from, c_to)) = v_folded) DESC NULLS LAST, m.title, v.product_id, v.sort_order, v.id) AS rn
        FROM public.product_variants v
        LEFT JOIN LATERAL (
          SELECT t.title FROM public.product_translations t
          WHERE t.store_id = v_store AND t.product_id = v.product_id
          ORDER BY (t.lang_code = 'az') DESC, t.lang_code LIMIT 1
        ) m ON true
        WHERE v.store_id = v_store
          AND (lower(translate(v.sku, c_from, c_to)) LIKE ALL (v_patterns)
            OR v.product_id IN (SELECT t.product_id FROM public.product_translations t
                                WHERE t.store_id = v_store AND lower(translate(t.title, c_from, c_to)) LIKE ALL (v_patterns)))
        ORDER BY rn LIMIT 20
      ) f;
    END IF;
  END IF;

  SELECT jsonb_agg(jsonb_build_object(
      'variant_id', v.id,
      'product_id', v.product_id,
      'sku', v.sku,
      'title', COALESCE((SELECT t.title FROM public.product_translations t
                         WHERE t.store_id = v_store AND t.product_id = v.product_id
                         ORDER BY (t.lang_code = 'az') DESC, t.lang_code LIMIT 1), v.sku, ''),
      'image', (SELECT i.url FROM public.product_images i
                WHERE i.store_id = v_store AND i.product_id = v.product_id
                ORDER BY i.sort_order, i.id LIMIT 1),
      'options', (SELECT COALESCE(jsonb_agg(jsonb_build_object('name', ot.name, 'value', ov.value)
                                            ORDER BY ot.sort_order, ot.id), '[]'::jsonb)
                  FROM public.variant_option_values vo
                  JOIN public.product_option_values ov ON ov.store_id = vo.store_id AND ov.id = vo.option_value_id
                  JOIN public.product_option_types ot ON ot.store_id = ov.store_id AND ot.id = ov.option_type_id
                  WHERE vo.store_id = v_store AND vo.variant_id = v.id),
      'price', v.price,
      'on_hand', v.on_hand,
      'available', a.available_quantity,
      'reserved_quantity', a.reserved_quantity,
      'pack_quantity', COALESCE(v_packs[x.n], 1),
      -- A gift box lists its parts (S13), without prices; null for any other item.
      'box_parts', CASE WHEN p.kind = 'bundle' THEN (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'title', COALESCE((SELECT t.title FROM public.product_translations t
                               WHERE t.store_id = v_store AND t.product_id = cv.product_id
                               ORDER BY (t.lang_code = 'az') DESC, t.lang_code LIMIT 1), cv.sku, ''),
            'quantity', bp.quantity) ORDER BY bp.line_no), '[]'::jsonb)
        FROM public.bundle_parts bp
        JOIN public.product_variants cv ON cv.store_id = bp.store_id AND cv.id = bp.variant_id
        WHERE bp.store_id = v_store AND bp.box_product_id = v.product_id) END,
      -- Who holds the unit is shown only where nothing is free. A gift box batch's hold has no customer.
      'reservations', CASE WHEN a.available_quantity <= 0 THEN (
        SELECT COALESCE(jsonb_agg(jsonb_build_object('variant_id', r.variant_id, 'reservation_number', r.reservation_number,
            'customer_name', COALESCE(r.customer_name, ''), 'quantity', r.quantity) ORDER BY r.created_at, r.id), '[]'::jsonb)
        FROM public.reservations r
        WHERE r.store_id = v_store AND r.variant_id = v.id AND r.status = 'active') ELSE '[]'::jsonb END
    ) ORDER BY x.n)
  INTO v_items
  FROM unnest(v_ids) WITH ORDINALITY x(id, n)
  JOIN public.product_variants v ON v.store_id = v_store AND v.id = x.id
  JOIN public.products p ON p.store_id = v_store AND p.id = v.product_id
  JOIN public.product_variant_availability a ON a.variant_id = v.id;

  RETURN jsonb_build_object('matched_by', v_matched, 'items', COALESCE(v_items, '[]'::jsonb));
END;
$function$;

REVOKE ALL ON FUNCTION public.counter_lookup(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.counter_lookup(text, uuid) TO service_role, store_api;
