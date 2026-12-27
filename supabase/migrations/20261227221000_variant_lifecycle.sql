-- Phase 4 (#754): variant archive / restore and atomic default variant switch.
-- Applies cleanly to empty databases and databases with existing rows (existing variants stay active with archived_at = NULL).

ALTER TABLE public.product_variants
  ADD COLUMN archived_at timestamptz;

CREATE INDEX idx_product_variants_active_product_sort
  ON public.product_variants USING btree (product_id, sort_order)
  WHERE (archived_at IS NULL);

-- Guard variant lifecycle invariants in the database.
CREATE OR REPLACE FUNCTION public.trg_guard_variant_lifecycle()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NEW.archived_at IS NOT NULL THEN
    IF NEW.is_default THEN
      IF TG_OP = 'INSERT' OR OLD.is_default IS DISTINCT FROM NEW.is_default THEN
        RAISE EXCEPTION 'Archived variant % cannot be the default variant', NEW.id USING ERRCODE = 'ST221';
      END IF;
      RAISE EXCEPTION 'Default variant % cannot be archived; promote another variant first', NEW.id USING ERRCODE = 'ST219';
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.archived_at IS NULL AND EXISTS (
      SELECT 1 FROM public.reservations AS r
      WHERE r.store_id = NEW.store_id AND r.variant_id = NEW.id AND r.status = 'active'
    ) THEN
      RAISE EXCEPTION 'Variant % has active reservations and cannot be archived', NEW.id USING ERRCODE = 'ST220';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER trg_guard_variant_lifecycle
  BEFORE INSERT OR UPDATE OF archived_at, is_default ON public.product_variants
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_variant_lifecycle();

-- Refuse new online/phone order lines pointing at an archived variant (ST222).
-- Latest definition: supabase/schema.snapshot.txt (trg_order_item_product_on_sale).
CREATE OR REPLACE FUNCTION public.trg_order_item_product_on_sale()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_status text;
  v_variant_archived_at timestamptz;
BEGIN
  IF NEW.variant_id IS NOT NULL THEN
    SELECT v.archived_at INTO v_variant_archived_at
    FROM public.product_variants AS v
    WHERE v.id = NEW.variant_id;
    IF v_variant_archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'Variant % is archived and not for sale', NEW.variant_id USING ERRCODE = 'ST222';
    END IF;
  END IF;

  SELECT p.status INTO v_status
  FROM public.products AS p
  WHERE p.id = COALESCE((SELECT v.product_id FROM public.product_variants AS v WHERE v.id = NEW.variant_id),
                        NEW.product_id);
  IF v_status IS NULL OR v_status = 'active' THEN
    RETURN NEW;
  END IF;
  IF v_status = 'archived' THEN
    RAISE EXCEPTION 'Product % is archived and not for sale', NEW.product_id USING ERRCODE = 'ST215';
  END IF;
  IF (SELECT o.source FROM public.orders AS o WHERE o.id = NEW.order_id) = 'online' THEN
    RAISE EXCEPTION 'Product % is hidden and not sold online', NEW.product_id USING ERRCODE = 'ST216';
  END IF;
  RETURN NEW;
END;
$function$;

-- Refuse new counter-sale lines pointing at an archived variant (ST222).
-- Latest definition: supabase/schema.snapshot.txt (trg_counter_sale_line_product_on_sale).
CREATE OR REPLACE FUNCTION public.trg_counter_sale_line_product_on_sale()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_product_status text;
  v_variant_archived_at timestamptz;
BEGIN
  SELECT p.status, v.archived_at
  INTO v_product_status, v_variant_archived_at
  FROM public.product_variants AS v
  JOIN public.products AS p ON p.store_id = v.store_id AND p.id = v.product_id
  WHERE v.id = NEW.variant_id;

  IF v_variant_archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Variant % is archived and not for sale', NEW.variant_id USING ERRCODE = 'ST222';
  END IF;
  IF v_product_status = 'archived' THEN
    RAISE EXCEPTION 'The product of variant % is archived and not for sale', NEW.variant_id USING ERRCODE = 'ST215';
  END IF;
  RETURN NEW;
END;
$function$;

-- Atomically promote an active variant to default for its product and sync products.price.
CREATE OR REPLACE FUNCTION public.set_default_variant(p_variant_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid;
  v_product_id uuid;
  v_price numeric(10,2);
  v_archived_at timestamptz;
  v_was_default boolean;
BEGIN
  PERFORM public.assert_row_in_store('product_variants', p_variant_id);

  SELECT pv.store_id, pv.product_id, pv.price, pv.archived_at, pv.is_default
  INTO v_store, v_product_id, v_price, v_archived_at, v_was_default
  FROM public.product_variants AS pv
  WHERE pv.id = p_variant_id;

  IF v_product_id IS NULL THEN
    RAISE EXCEPTION 'Variant % not found', p_variant_id USING ERRCODE = 'ST002';
  END IF;
  IF v_archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Archived variant % cannot be the default variant', p_variant_id USING ERRCODE = 'ST221';
  END IF;

  -- Lock all sibling variants for this product to avoid races against idx_product_variants_single_default.
  PERFORM 1
  FROM public.product_variants AS pv
  WHERE pv.store_id = v_store AND pv.product_id = v_product_id
  FOR UPDATE;

  IF NOT v_was_default THEN
    UPDATE public.product_variants AS pv
    SET is_default = false, updated_at = now()
    WHERE pv.store_id = v_store AND pv.product_id = v_product_id AND pv.is_default AND pv.id <> p_variant_id;

    UPDATE public.product_variants AS pv
    SET is_default = true, updated_at = now()
    WHERE pv.store_id = v_store AND pv.id = p_variant_id AND NOT pv.is_default;
  END IF;

  UPDATE public.products AS p
  SET price = v_price
  WHERE p.store_id = v_store AND p.id = v_product_id AND p.price IS DISTINCT FROM v_price;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_default_variant(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_default_variant(uuid) TO service_role, store_api;

-- Exclude archived variants from public storefront availability (keeps view signature & typmods intact).
-- Latest definition: supabase/schema.snapshot.txt (private.public_variant_availability).
CREATE OR REPLACE FUNCTION private.public_variant_availability()
 RETURNS TABLE(variant_id uuid, product_id uuid, available_quantity numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT a.variant_id, a.product_id, a.available_quantity
  FROM public.product_variant_availability AS a
  JOIN public.product_variants AS pv ON pv.id = a.variant_id
  WHERE pv.archived_at IS NULL
    AND (pv.store_id = public.current_store_id()
         OR (public.current_store_id() IS NULL
             AND (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') = 'service_role'))
$function$;

-- Exclude archived variants from till lookup.
-- Latest definition: supabase/schema.snapshot.txt (counter_lookup).
CREATE OR REPLACE FUNCTION public.counter_lookup(p_query text DEFAULT NULL::text, p_product_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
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
    WHERE v.store_id = v_store AND v.product_id = p_product_id AND v.archived_at IS NULL;
  ELSE
    v_matched := 'barcode';
    SELECT array_agg(b.variant_id ORDER BY pv.sort_order, pv.id), array_agg(b.pack_quantity ORDER BY pv.sort_order, pv.id)
    INTO v_ids, v_packs
    FROM public.variant_barcodes b
    JOIN public.product_variants pv ON pv.store_id = b.store_id AND pv.id = b.variant_id
    WHERE b.store_id = v_store AND b.barcode = p_query AND pv.archived_at IS NULL;

    IF v_ids IS NULL THEN
      v_matched := 'search';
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
          AND v.archived_at IS NULL
          AND v.product_id IN (SELECT ap.id FROM public.products ap WHERE ap.store_id = v_store AND ap.status <> 'archived')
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
      'box_parts', CASE WHEN p.kind = 'bundle' THEN (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'title', COALESCE((SELECT t.title FROM public.product_translations t
                               WHERE t.store_id = v_store AND t.product_id = cv.product_id
                               ORDER BY (t.lang_code = 'az') DESC, t.lang_code LIMIT 1), cv.sku, ''),
            'quantity', bp.quantity) ORDER BY bp.line_no), '[]'::jsonb)
        FROM public.bundle_parts bp
        JOIN public.product_variants cv ON cv.store_id = bp.store_id AND cv.id = bp.variant_id
        WHERE bp.store_id = v_store AND bp.box_product_id = v.product_id) END,
      'reservations', CASE WHEN a.available_quantity <= 0 THEN (
        SELECT COALESCE(jsonb_agg(jsonb_build_object('variant_id', r.variant_id, 'reservation_number', r.reservation_number,
            'customer_name', COALESCE(r.customer_name, ''), 'quantity', r.quantity) ORDER BY r.created_at, r.id), '[]'::jsonb)
        FROM public.reservations r
        WHERE r.store_id = v_store AND r.variant_id = v.id AND r.status = 'active') ELSE '[]'::jsonb END
    ) ORDER BY x.n)
  INTO v_items
  FROM unnest(v_ids) WITH ORDINALITY x(id, n)
  JOIN public.product_variants v ON v.store_id = v_store AND v.id = x.id AND v.archived_at IS NULL
  JOIN public.products p ON p.store_id = v_store AND p.id = v.product_id AND p.status <> 'archived'
  JOIN public.product_variant_availability a ON a.variant_id = v.id;

  RETURN jsonb_build_object('matched_by', v_matched, 'items', COALESCE(v_items, '[]'::jsonb));
END;
$function$;
