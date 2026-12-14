-- S13 gift boxes (spec AC 1-2, design note §Data): the box and its parts list.
--   trg_lock_bundle_parts: the parts list of a box with stock or an open batch does not change (ST131).
--   save_gift_box(p_product_id, p_actor_id, p_payload): the owner creates (p_product_id null) or edits a box. Payload:
--     name (one name, kept as the az, en and ru title), price (> 0, two decimals), sku, barcode, parts
--     [{variant_id, quantity, returnable}]. The list is checked (ST130: 2-20 lines, qty 1-99, no part twice, at least
--     one stocked part, no box in a box, a service part needs a cost) and replaced only when it differs, so an edit of
--     the price of a box with stock keeps its list. A box starts with on hand 0 and no cost: its cost comes from its
--     batches. ST139: not the owner. ST016: no such box.
--   gift_box_max_boxes(p_product_id): how many boxes the parts free now (on hand less active holds) would make.
-- New functions and one trigger: the same on an empty database and on one with rows.

CREATE FUNCTION public.trg_lock_bundle_parts()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_box uuid := CASE WHEN TG_OP = 'INSERT' THEN NEW.box_product_id ELSE OLD.box_product_id END;
BEGIN
  IF EXISTS (
       SELECT 1 FROM public.product_variants pv WHERE pv.product_id = v_box AND pv.on_hand <> 0)
     OR EXISTS (
       SELECT 1 FROM public.assembly_batches ab WHERE ab.box_product_id = v_box AND ab.status = 'open') THEN
    RAISE EXCEPTION 'The parts list of a box with stock or an open batch cannot change' USING ERRCODE = 'ST131';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_lock_bundle_parts() FROM PUBLIC, anon, authenticated, store_api;

CREATE TRIGGER trg_bundle_parts_lock BEFORE INSERT OR UPDATE OR DELETE ON public.bundle_parts
  FOR EACH ROW EXECUTE FUNCTION public.trg_lock_bundle_parts();

CREATE FUNCTION public.save_gift_box(p_product_id uuid, p_actor_id uuid, p_payload jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_id uuid := p_product_id;
  v_var uuid;
  v_name text := NULLIF(trim(COALESCE(p_payload->>'name', '')), '');
  v_price numeric;
  v_sku text := NULLIF(trim(COALESCE(p_payload->>'sku', '')), '');
  v_barcode text := NULLIF(trim(COALESCE(p_payload->>'barcode', '')), '');
  v_parts jsonb := p_payload->'parts';
  v_part jsonb;
  v_n integer;
  v_line integer := 0;
  v_vid uuid;
  v_qty integer;
  v_track boolean;
  v_kind text;
  v_stocked integer := 0;
  v_cost_ok boolean;
  v_same boolean;
BEGIN
  PERFORM public.assert_row_in_store('products', p_product_id);
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_actor_id AND u.store_id = v_store AND u.role = 'admin') THEN
    RAISE EXCEPTION 'Only the owner changes gift boxes' USING ERRCODE = 'ST139';
  END IF;
  IF v_name IS NULL OR char_length(v_name) > 200 THEN
    RAISE EXCEPTION 'A gift box needs a name' USING ERRCODE = 'ST130';
  END IF;
  IF jsonb_typeof(p_payload->'price') <> 'number' THEN
    RAISE EXCEPTION 'A gift box needs a price above 0' USING ERRCODE = 'ST130';
  END IF;
  v_price := (p_payload->>'price')::numeric;
  IF v_price <= 0 OR v_price <> round(v_price, 2) OR v_price >= 100000000 THEN
    RAISE EXCEPTION 'A gift box needs a price above 0 with at most two decimals' USING ERRCODE = 'ST130';
  END IF;

  -- The parts list: checked in full before anything is written.
  IF p_product_id IS NULL AND jsonb_typeof(v_parts) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'A gift box needs its parts' USING ERRCODE = 'ST130';
  END IF;
  IF jsonb_typeof(v_parts) = 'array' THEN
    v_n := jsonb_array_length(v_parts);
    IF v_n < 2 OR v_n > 20 THEN
      RAISE EXCEPTION 'A gift box has 2 to 20 parts, not %', v_n USING ERRCODE = 'ST130';
    END IF;
    FOR v_part IN SELECT e FROM jsonb_array_elements(v_parts) e LOOP
      IF jsonb_typeof(v_part->'quantity') <> 'number' OR jsonb_typeof(v_part->'variant_id') <> 'string' THEN
        RAISE EXCEPTION 'Each part needs a variant and a quantity' USING ERRCODE = 'ST130';
      END IF;
      v_vid := (v_part->>'variant_id')::uuid;
      IF (v_part->>'quantity')::numeric NOT BETWEEN 1 AND 99
         OR (v_part->>'quantity')::numeric <> trunc((v_part->>'quantity')::numeric) THEN
        RAISE EXCEPTION 'A part quantity is a whole number from 1 to 99' USING ERRCODE = 'ST130';
      END IF;
      SELECT pv.track_stock, p.kind INTO v_track, v_kind
      FROM public.product_variants pv JOIN public.products p ON p.id = pv.product_id
      WHERE pv.id = v_vid AND pv.store_id = v_store;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Part not found: %', v_vid USING ERRCODE = 'ST130';
      END IF;
      IF v_kind = 'bundle' THEN
        RAISE EXCEPTION 'A gift box cannot be a part of a box' USING ERRCODE = 'ST130';
      END IF;
      IF (SELECT count(*) FROM jsonb_array_elements(v_parts) e WHERE (e->>'variant_id')::uuid = v_vid) > 1 THEN
        RAISE EXCEPTION 'A part is listed twice' USING ERRCODE = 'ST130';
      END IF;
      IF v_track THEN
        v_stocked := v_stocked + 1;
      ELSE
        -- A service part (no stock) is costed from its kept cost: above 0, or 0 with the "pulsuz" tick.
        SELECT (COALESCE(vc.avg_cost, vc.cost_price, 0) > 0 OR vc.cost_is_free) INTO v_cost_ok
        FROM public.variant_costs vc WHERE vc.variant_id = v_vid;
        IF NOT COALESCE(v_cost_ok, false) THEN
          RAISE EXCEPTION 'Service part % has no cost', v_vid USING ERRCODE = 'ST130';
        END IF;
      END IF;
    END LOOP;
    IF v_stocked = 0 THEN
      RAISE EXCEPTION 'A gift box needs at least one stocked part' USING ERRCODE = 'ST130';
    END IF;
  END IF;

  IF p_product_id IS NULL THEN
    v_id := pg_catalog.gen_random_uuid();
    INSERT INTO public.products (id, store_id, kind, sku, slug, price, stock)
    VALUES (v_id, v_store, 'bundle', v_sku, 'gift-box-' || replace(v_id::text, '-', ''), v_price, 0);
    INSERT INTO public.product_variants (product_id, store_id, sku, barcode, price, track_stock, is_default, sort_order)
    VALUES (v_id, v_store, v_sku, v_barcode, v_price, true, true, 0)
    RETURNING id INTO v_var;
  ELSE
    UPDATE public.products SET sku = v_sku, price = v_price, updated_at = now()
    WHERE id = p_product_id AND kind = 'bundle';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Gift box not found' USING ERRCODE = 'ST016';
    END IF;
    UPDATE public.product_variants SET sku = v_sku, barcode = v_barcode, price = v_price, updated_at = now()
    WHERE product_id = p_product_id
    RETURNING id INTO v_var;
    DELETE FROM public.product_translations WHERE product_id = p_product_id;
  END IF;
  -- The till scans variant_barcodes (counter lookup), so the box's barcode lives there too.
  DELETE FROM public.variant_barcodes WHERE variant_id = v_var AND is_primary;
  IF v_barcode IS NOT NULL THEN
    INSERT INTO public.variant_barcodes (store_id, variant_id, barcode, is_primary, pack_quantity)
    VALUES (v_store, v_var, v_barcode, true, 1);
  END IF;
  INSERT INTO public.product_translations (product_id, store_id, lang_code, title)
  SELECT v_id, v_store, l, v_name FROM unnest(ARRAY['az', 'en', 'ru']) l;

  IF jsonb_typeof(v_parts) = 'array' THEN
    SELECT COALESCE(array_agg(bp.variant_id::text || ':' || bp.quantity || ':' || bp.returnable ORDER BY bp.line_no), '{}')
       = COALESCE((SELECT array_agg((e->>'variant_id') || ':' || ((e->>'quantity')::numeric)::integer || ':'
                                    || COALESCE((e->>'returnable')::boolean, true) ORDER BY o)
                   FROM jsonb_array_elements(v_parts) WITH ORDINALITY AS x(e, o)), '{}')
      INTO v_same
    FROM public.bundle_parts bp WHERE bp.box_product_id = v_id;
    IF NOT v_same THEN
      DELETE FROM public.bundle_parts WHERE box_product_id = v_id;
      FOR v_part IN SELECT e FROM jsonb_array_elements(v_parts) e LOOP
        v_line := v_line + 1;
        v_qty := (v_part->>'quantity')::numeric::integer;
        INSERT INTO public.bundle_parts (store_id, box_product_id, line_no, variant_id, quantity, returnable)
        VALUES (v_store, v_id, v_line, (v_part->>'variant_id')::uuid, v_qty,
                COALESCE((v_part->>'returnable')::boolean, true));
      END LOOP;
    END IF;
  END IF;
  RETURN v_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.save_gift_box(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.save_gift_box(uuid, uuid, jsonb) TO service_role;

CREATE FUNCTION public.gift_box_max_boxes(p_product_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT COALESCE(min(floor(GREATEST(pv.on_hand - COALESCE((
           SELECT sum(r.quantity) FROM public.reservations r
           WHERE r.variant_id = pv.id AND r.status = 'active'), 0), 0) / bp.quantity))::integer, 0)
  FROM public.bundle_parts bp
  JOIN public.product_variants pv ON pv.id = bp.variant_id
  WHERE bp.box_product_id = p_product_id AND pv.track_stock;
$function$;
REVOKE ALL ON FUNCTION public.gift_box_max_boxes(uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.gift_box_max_boxes(uuid) TO service_role;
