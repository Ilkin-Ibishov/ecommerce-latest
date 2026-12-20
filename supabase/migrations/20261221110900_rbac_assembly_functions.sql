-- #539 F3 (rbac-v1.md §9.3, Appendix B rows 8, 15, 22, 23, 34, 57; S43): gift box functions check permissions
-- (RB001 instead of ST139 for the role). Confirming boxes and writing off a part need stock.manage; planning,
-- closing or cancelling a batch and breaking boxes need stock.adjust; saving a gift box needs products.manage.
-- Who may prepare a batch (owner or seller, ST130) is eligibility and stays.
-- Each body is copied from its latest definition (named per function); only the role checks change. Signatures,
-- SECURITY DEFINER/INVOKER, search_path and grants are unchanged (CREATE OR REPLACE keeps grants). A pure refusal is
-- now RB001 (403 missing_permission, from require_permission); outcome branches keep their codes. Every function that
-- checks a permission carries COMMENT 'perm:<expr>' (registry RPC_PERMISSIONS, §9.1). No rows change, so this applies
-- to an empty database and to one with data.
-- Rollback: supabase/rollbacks/20261221110900_rbac_assembly_functions.down.sql

-- confirm_assembly: source 20261215130800_s13_assembly_batch_functions.sql.
CREATE OR REPLACE FUNCTION public.confirm_assembly(p_batch_id uuid, p_boxes integer, p_idempotency_key text, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_batch public.assembly_batches%ROWTYPE;
  v_unit numeric(12,4) := 0;
  v_confirm uuid := pg_catalog.gen_random_uuid();
  v_part record;
  v_done integer;
BEGIN
  PERFORM public.assert_row_in_store('assembly_batches', p_batch_id);
  PERFORM public.require_permission(p_actor_id, ARRAY['stock.manage']);
  IF COALESCE(char_length(p_idempotency_key), 0) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'A confirm needs an idempotency key' USING ERRCODE = 'ST130';
  END IF;
  SELECT * INTO v_batch FROM public.assembly_batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Batch not found' USING ERRCODE = 'ST016';
  END IF;
  SELECT ac.boxes INTO v_done FROM public.assembly_confirms ac
  WHERE ac.batch_id = p_batch_id AND ac.idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_done <> p_boxes THEN
      RAISE EXCEPTION 'This confirm was already saved with % boxes', v_done USING ERRCODE = 'ST133';
    END IF;
    RETURN public.assembly_batch_json(p_batch_id);
  END IF;
  IF v_batch.status <> 'open' THEN
    RAISE EXCEPTION 'Batch % is %', v_batch.batch_number, v_batch.status USING ERRCODE = 'ST134';
  END IF;
  IF p_boxes IS NULL OR p_boxes < 1 OR p_boxes > public.assembly_batch_possible(p_batch_id) THEN
    RAISE EXCEPTION 'The batch can make % more boxes', public.assembly_batch_possible(p_batch_id) USING ERRCODE = 'ST133';
  END IF;

  -- Parts and the box in id order (the lock order of planning, selling and breaking). The cost is read before the
  -- parts go out.
  PERFORM 1 FROM public.product_variants pv
  WHERE pv.id IN (SELECT bp.variant_id FROM public.bundle_parts bp WHERE bp.box_product_id = v_batch.box_product_id)
     OR pv.id = v_batch.box_variant_id
  ORDER BY pv.id FOR UPDATE;
  -- A till sale may have taken held parts after the seller confirmed taking reserved units: never make boxes from
  -- parts that are gone, whatever the store's negative-stock setting.
  SELECT pv.sku, pv.on_hand INTO v_part
  FROM public.bundle_parts bp JOIN public.product_variants pv ON pv.id = bp.variant_id
  WHERE bp.box_product_id = v_batch.box_product_id AND pv.track_stock AND pv.on_hand < bp.quantity * p_boxes
  ORDER BY pv.id LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Part % has only % on hand', COALESCE(v_part.sku, '?'), v_part.on_hand USING ERRCODE = 'ST133';
  END IF;
  SELECT COALESCE(sum(bp.quantity * COALESCE(vc.avg_cost, vc.cost_price, 0)), 0) INTO v_unit
  FROM public.bundle_parts bp LEFT JOIN public.variant_costs vc ON vc.variant_id = bp.variant_id
  WHERE bp.box_product_id = v_batch.box_product_id;

  INSERT INTO public.assembly_confirms (id, store_id, batch_id, boxes, unit_cost, idempotency_key, actor_id)
  VALUES (v_confirm, v_store, p_batch_id, p_boxes, v_unit, p_idempotency_key, p_actor_id);

  FOR v_part IN
    SELECT bp.variant_id, bp.quantity FROM public.bundle_parts bp
    JOIN public.product_variants pv ON pv.id = bp.variant_id
    WHERE bp.box_product_id = v_batch.box_product_id AND pv.track_stock
    ORDER BY bp.variant_id
  LOOP
    PERFORM public.assembly_lower_hold(p_batch_id, v_part.variant_id, v_part.quantity * p_boxes, p_actor_id, true);
    INSERT INTO public.stock_movements (store_id, variant_id, quantity_delta, reason, reference_type, reference_id,
                                        transaction_id, actor_id, note)
    VALUES (v_store, v_part.variant_id, -(v_part.quantity * p_boxes), 'assembly_consume', 'assembly_confirm',
            v_confirm::text, p_batch_id, p_actor_id, v_batch.batch_number);
  END LOOP;
  INSERT INTO public.stock_movements (store_id, variant_id, quantity_delta, reason, reference_type, reference_id,
                                      transaction_id, actor_id, note)
  VALUES (v_store, v_batch.box_variant_id, p_boxes, 'assembly_produce', 'assembly_confirm', v_confirm::text,
          p_batch_id, p_actor_id, v_batch.batch_number);

  UPDATE public.assembly_batches SET confirmed = confirmed + p_boxes, updated_at = now() WHERE id = p_batch_id;
  IF public.assembly_batch_possible(p_batch_id) = 0 THEN
    PERFORM public.assembly_release_holds(p_batch_id, p_actor_id, 'Batch done');
    UPDATE public.assembly_batches
    SET status = 'closed', closed_by = p_actor_id, closed_at = now(), lost = planned - confirmed, updated_at = now()
    WHERE id = p_batch_id;
  END IF;
  RETURN public.assembly_batch_json(p_batch_id) || jsonb_build_object('unit_cost', v_unit);
END;
$function$;
COMMENT ON FUNCTION public.confirm_assembly(uuid, integer, text, uuid) IS 'perm:stock.manage';

-- damage_assembly_part: source 20261215130800_s13_assembly_batch_functions.sql.
CREATE OR REPLACE FUNCTION public.damage_assembly_part(p_batch_id uuid, p_variant_id uuid, p_quantity integer, p_note text, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_batch public.assembly_batches%ROWTYPE;
  v_possible integer;
  v_part record;
BEGIN
  PERFORM public.assert_row_in_store('assembly_batches', p_batch_id);
  PERFORM public.require_permission(p_actor_id, ARRAY['stock.manage']);
  SELECT * INTO v_batch FROM public.assembly_batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Batch not found' USING ERRCODE = 'ST016';
  END IF;
  IF v_batch.status <> 'open' THEN
    RAISE EXCEPTION 'Batch % is %', v_batch.batch_number, v_batch.status USING ERRCODE = 'ST134';
  END IF;
  IF p_quantity IS NULL OR p_quantity < 1 THEN
    RAISE EXCEPTION 'Write off at least one part' USING ERRCODE = 'ST133';
  END IF;
  PERFORM 1 FROM public.product_variants pv WHERE pv.id = p_variant_id FOR UPDATE;
  PERFORM public.assembly_lower_hold(p_batch_id, p_variant_id, p_quantity, p_actor_id, false);
  INSERT INTO public.assembly_losses (store_id, batch_id, variant_id, quantity, note, actor_id)
  VALUES (v_store, p_batch_id, p_variant_id, p_quantity, NULLIF(trim(COALESCE(p_note, '')), ''), p_actor_id);
  -- 'damaged:' keeps the S4 loss report's reason code.
  INSERT INTO public.stock_movements (store_id, variant_id, quantity_delta, reason, reference_type, reference_id,
                                      transaction_id, actor_id, note)
  VALUES (v_store, p_variant_id, -p_quantity, 'damage_write_off', 'assembly_batch', p_batch_id::text, p_batch_id,
          p_actor_id, 'damaged: ' || v_batch.batch_number || COALESCE(' ' || NULLIF(trim(COALESCE(p_note, '')), ''), ''));

  v_possible := public.assembly_batch_possible(p_batch_id);
  UPDATE public.assembly_batches SET lost = planned - confirmed - v_possible, updated_at = now() WHERE id = p_batch_id;
  -- The other parts' holds shrink to what the batch can still make, so the units no box needs are free again.
  IF v_possible > 0 THEN
    FOR v_part IN
      SELECT r.variant_id, r.quantity - bp.quantity * v_possible AS extra
      FROM public.reservations r
      JOIN public.bundle_parts bp ON bp.box_product_id = v_batch.box_product_id AND bp.variant_id = r.variant_id
      WHERE r.assembly_batch_id = p_batch_id AND r.status = 'active' AND r.quantity > bp.quantity * v_possible
      ORDER BY r.variant_id
    LOOP
      PERFORM public.assembly_lower_hold(p_batch_id, v_part.variant_id, v_part.extra, p_actor_id, false);
    END LOOP;
  END IF;
  IF v_possible = 0 THEN
    PERFORM public.assembly_release_holds(p_batch_id, p_actor_id, 'Batch done');
    UPDATE public.assembly_batches SET status = 'closed', closed_by = p_actor_id, closed_at = now(), updated_at = now()
    WHERE id = p_batch_id;
  END IF;
  RETURN public.assembly_batch_json(p_batch_id);
END;
$function$;
COMMENT ON FUNCTION public.damage_assembly_part(uuid, uuid, integer, text, uuid) IS 'perm:stock.manage';

-- end_assembly_batch: source 20261215130800_s13_assembly_batch_functions.sql.
CREATE OR REPLACE FUNCTION public.end_assembly_batch(p_batch_id uuid, p_cancel boolean, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_batch public.assembly_batches%ROWTYPE;
BEGIN
  PERFORM public.assert_row_in_store('assembly_batches', p_batch_id);
  PERFORM public.require_permission(p_actor_id, ARRAY['stock.adjust']);
  SELECT * INTO v_batch FROM public.assembly_batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Batch not found' USING ERRCODE = 'ST016';
  END IF;
  IF v_batch.status <> 'open' THEN
    RAISE EXCEPTION 'Batch % is %', v_batch.batch_number, v_batch.status USING ERRCODE = 'ST134';
  END IF;
  IF p_cancel AND v_batch.confirmed > 0 THEN
    RAISE EXCEPTION 'Batch % has boxes; close it instead', v_batch.batch_number USING ERRCODE = 'ST134';
  END IF;
  PERFORM public.assembly_release_holds(p_batch_id, p_actor_id, CASE WHEN p_cancel THEN 'Batch cancelled' ELSE 'Batch closed' END);
  UPDATE public.assembly_batches
  SET status = CASE WHEN p_cancel THEN 'cancelled' ELSE 'closed' END, closed_by = p_actor_id, closed_at = now(),
      updated_at = now()
  WHERE id = p_batch_id;
  RETURN public.assembly_batch_json(p_batch_id);
END;
$function$;
COMMENT ON FUNCTION public.end_assembly_batch(uuid, boolean, uuid) IS 'perm:stock.adjust';

-- plan_assembly_batch: source 20261215130800_s13_assembly_batch_functions.sql.
CREATE OR REPLACE FUNCTION public.plan_assembly_batch(p_box_product_id uuid, p_planned integer, p_ready_by date, p_assignee_id uuid, p_note text, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_box_variant uuid;
  v_part record;
  v_short jsonb := '[]'::jsonb;
  v_max integer;
  v_n integer;
  v_number text;
  v_id uuid;
BEGIN
  PERFORM public.assert_row_in_store('products', p_box_product_id);
  PERFORM public.require_permission(p_actor_id, ARRAY['stock.adjust']);
  IF p_planned IS NULL OR p_planned < 1 OR p_planned > 10000 THEN
    RAISE EXCEPTION 'Plan 1 to 10000 boxes' USING ERRCODE = 'ST130';
  END IF;
  IF p_assignee_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.users u WHERE u.id = p_assignee_id AND u.store_id = v_store AND u.role IN ('admin', 'staff')) THEN
    RAISE EXCEPTION 'The person who prepares the batch must be the owner or a seller' USING ERRCODE = 'ST130';
  END IF;
  SELECT pv.id INTO v_box_variant
  FROM public.products p JOIN public.product_variants pv ON pv.product_id = p.id
  WHERE p.id = p_box_product_id AND p.kind = 'bundle';
  IF v_box_variant IS NULL OR NOT EXISTS (SELECT 1 FROM public.bundle_parts bp WHERE bp.box_product_id = p_box_product_id) THEN
    RAISE EXCEPTION 'Gift box not found or has no parts' USING ERRCODE = 'ST016';
  END IF;

  -- Lock the stocked parts in id order (the same order everywhere, so two plans cannot deadlock), then check all.
  PERFORM 1 FROM public.product_variants pv
  WHERE pv.id IN (SELECT bp.variant_id FROM public.bundle_parts bp WHERE bp.box_product_id = p_box_product_id)
    AND pv.track_stock
  ORDER BY pv.id FOR UPDATE;
  FOR v_part IN
    SELECT bp.variant_id, bp.quantity, bp.line_no,
      pv.on_hand - COALESCE((SELECT sum(r.quantity) FROM public.reservations r
                             WHERE r.variant_id = bp.variant_id AND r.status = 'active'), 0) AS available
    FROM public.bundle_parts bp JOIN public.product_variants pv ON pv.id = bp.variant_id
    WHERE bp.box_product_id = p_box_product_id AND pv.track_stock
    ORDER BY bp.line_no
  LOOP
    IF v_part.available < v_part.quantity * p_planned THEN
      v_short := v_short || jsonb_build_object('variant_id', v_part.variant_id, 'need', v_part.quantity * p_planned,
                                               'available', GREATEST(v_part.available, 0));
    END IF;
  END LOOP;
  IF jsonb_array_length(v_short) > 0 THEN
    v_max := public.gift_box_max_boxes(p_box_product_id);
    RAISE EXCEPTION 'Not enough parts for % boxes', p_planned USING ERRCODE = 'ST132',
      DETAIL = jsonb_build_object('max_boxes', v_max, 'short', v_short)::text;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('assembly_batch:' || v_store::text, 0));
  SELECT COALESCE(max(substring(ab.batch_number FROM 4)::integer), 0) + 1 INTO v_n
  FROM public.assembly_batches ab WHERE ab.store_id = v_store;
  v_number := 'QB-' || v_n;
  INSERT INTO public.assembly_batches (store_id, batch_number, box_product_id, box_variant_id, planned, ready_by,
                                       assignee_id, note, created_by)
  VALUES (v_store, v_number, p_box_product_id, v_box_variant, p_planned, p_ready_by, p_assignee_id,
          NULLIF(trim(COALESCE(p_note, '')), ''), p_actor_id)
  RETURNING id INTO v_id;

  PERFORM set_config('app.assembly_write', 'on', true);
  INSERT INTO public.reservations (store_id, reservation_number, variant_id, quantity, customer_name, customer_phone,
                                   hold_type, status, agreed_price, paid_amount, notes, created_by, assembly_batch_id)
  SELECT v_store, v_number || '-' || bp.line_no, bp.variant_id, bp.quantity * p_planned, '', '',
         'assembly', 'active', 0, 0, v_number, p_actor_id, v_id
  FROM public.bundle_parts bp JOIN public.product_variants pv ON pv.id = bp.variant_id
  WHERE bp.box_product_id = p_box_product_id AND pv.track_stock;
  PERFORM set_config('app.assembly_write', 'off', true);
  RETURN public.assembly_batch_json(v_id);
END;
$function$;
COMMENT ON FUNCTION public.plan_assembly_batch(uuid, integer, date, uuid, text, uuid) IS 'perm:stock.adjust';

-- break_gift_boxes: source 20261215130900_s13_break_gift_boxes.sql.
CREATE OR REPLACE FUNCTION public.break_gift_boxes(p_box_product_id uuid, p_boxes integer, p_note text, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_box_variant uuid;
  v_free numeric;
  v_break uuid := pg_catalog.gen_random_uuid();
  v_out numeric(12,2);
  v_in numeric(12,2);
  v_part record;
BEGIN
  PERFORM public.assert_row_in_store('products', p_box_product_id);
  PERFORM public.require_permission(p_actor_id, ARRAY['stock.adjust']);
  SELECT pv.id INTO v_box_variant
  FROM public.products p JOIN public.product_variants pv ON pv.product_id = p.id
  WHERE p.id = p_box_product_id AND p.kind = 'bundle';
  IF v_box_variant IS NULL THEN
    RAISE EXCEPTION 'Gift box not found' USING ERRCODE = 'ST016';
  END IF;
  -- The box and its parts, locked in id order like every other stock step.
  PERFORM 1 FROM public.product_variants pv
  WHERE pv.id = v_box_variant
     OR pv.id IN (SELECT bp.variant_id FROM public.bundle_parts bp WHERE bp.box_product_id = p_box_product_id)
  ORDER BY pv.id FOR UPDATE;
  SELECT pv.on_hand - COALESCE((SELECT sum(r.quantity) FROM public.reservations r
                                WHERE r.variant_id = pv.id AND r.status = 'active'), 0)
    INTO v_free
  FROM public.product_variants pv WHERE pv.id = v_box_variant;
  IF p_boxes IS NULL OR p_boxes < 1 OR p_boxes > v_free THEN
    RAISE EXCEPTION 'Only % boxes can be broken', GREATEST(v_free, 0) USING ERRCODE = 'ST135';
  END IF;

  INSERT INTO public.stock_movements (store_id, variant_id, quantity_delta, reason, reference_type, reference_id,
                                      transaction_id, actor_id, note)
  VALUES (v_store, v_box_variant, -p_boxes, 'assembly_break', 'assembly_break', v_break::text, v_break, p_actor_id,
          NULLIF(trim(COALESCE(p_note, '')), ''));
  FOR v_part IN
    SELECT bp.variant_id, bp.quantity FROM public.bundle_parts bp
    JOIN public.product_variants pv ON pv.id = bp.variant_id
    WHERE bp.box_product_id = p_box_product_id AND pv.track_stock
    ORDER BY bp.variant_id
  LOOP
    INSERT INTO public.stock_movements (store_id, variant_id, quantity_delta, reason, reference_type, reference_id,
                                        transaction_id, actor_id, note)
    VALUES (v_store, v_part.variant_id, v_part.quantity * p_boxes, 'assembly_break', 'assembly_break', v_break::text,
            v_break, p_actor_id, NULLIF(trim(COALESCE(p_note, '')), ''));
  END LOOP;

  SELECT COALESCE(sum(smc.total_cost) FILTER (WHERE sm.quantity_delta < 0), 0),
         COALESCE(sum(smc.total_cost) FILTER (WHERE sm.quantity_delta > 0), 0)
    INTO v_out, v_in
  FROM public.stock_movements sm JOIN public.stock_movement_costs smc ON smc.movement_id = sm.id
  WHERE sm.transaction_id = v_break AND sm.reason = 'assembly_break';
  INSERT INTO public.assembly_breaks (id, store_id, box_product_id, boxes, box_cost_out, parts_value_in, loss, note, actor_id)
  VALUES (v_break, v_store, p_box_product_id, p_boxes, v_out, v_in, v_out - v_in,
          NULLIF(trim(COALESCE(p_note, '')), ''), p_actor_id);
  RETURN jsonb_build_object('id', v_break, 'boxes', p_boxes, 'box_cost_out', v_out, 'parts_value_in', v_in,
                            'loss', v_out - v_in);
END;
$function$;
COMMENT ON FUNCTION public.break_gift_boxes(uuid, integer, text, uuid) IS 'perm:stock.adjust';

-- save_gift_box: source 20261215130700_s13_gift_box_functions.sql.
CREATE OR REPLACE FUNCTION public.save_gift_box(p_product_id uuid, p_actor_id uuid, p_payload jsonb)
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
  PERFORM public.require_permission(p_actor_id, ARRAY['products.manage']);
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
COMMENT ON FUNCTION public.save_gift_box(uuid, uuid, jsonb) IS 'perm:products.manage';
