-- S13 gift boxes (spec AC 3-8, design note §Reservation of parts and §Cost): preparing boxes in batches.
--   assembly_batch_possible(p_batch_id): boxes the batch can still make from its active part holds.
--   plan_assembly_batch: the owner plans N boxes; every stocked part is held (reservations, hold type 'assembly'),
--     all or none. ST132 when a part is short: DETAIL is JSON {max_boxes, short: [{variant_id, need, available}]}.
--   confirm_assembly: owner or seller confirms k boxes ready. Stocked parts out (assembly_consume) at their average
--     now, service parts at their kept cost, boxes in (assembly_produce) at Σ of those per box, holds lowered by
--     k × qty. ST133: more than the batch can still make. The same idempotency key twice counts once.
--   damage_assembly_part: owner or seller writes off a part damaged while preparing (damage_write_off) from the hold.
--     ST133: more than held. The batch's possible boxes drop (lost); a batch with nothing left to make closes.
--   close_assembly_batch / cancel_assembly_batch: owner only. Close releases the rest of the holds; cancel needs no
--     box confirmed (ST134). A batch that is not open takes nothing (ST134). ST139: role not allowed.
-- Holds change only with app.assembly_write on (the guard trigger refuses any other change, ST138).
-- New functions only: the same on an empty database and on one with rows.

CREATE FUNCTION public.assembly_batch_possible(p_batch_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT COALESCE(min(floor(COALESCE((
           SELECT sum(r.quantity) FROM public.reservations r
           WHERE r.assembly_batch_id = ab.id AND r.variant_id = bp.variant_id AND r.status = 'active'), 0)
         / bp.quantity))::integer, 0)
  FROM public.assembly_batches ab
  JOIN public.bundle_parts bp ON bp.box_product_id = ab.box_product_id
  JOIN public.product_variants pv ON pv.id = bp.variant_id AND pv.track_stock
  WHERE ab.id = p_batch_id;
$function$;
REVOKE ALL ON FUNCTION public.assembly_batch_possible(uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.assembly_batch_possible(uuid) TO service_role;

-- Releases the batch's active holds (close, cancel, nothing left to make). Caller holds the batch lock.
CREATE FUNCTION public.assembly_release_holds(p_batch_id uuid, p_actor_id uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  PERFORM set_config('app.assembly_write', 'on', true);
  UPDATE public.reservations
  SET status = 'released', released_by = p_actor_id, released_at = now(), release_reason = p_reason, updated_at = now()
  WHERE assembly_batch_id = p_batch_id AND status = 'active';
  PERFORM set_config('app.assembly_write', 'off', true);
END;
$function$;
REVOKE ALL ON FUNCTION public.assembly_release_holds(uuid, uuid, text) FROM PUBLIC, anon, authenticated, store_api, service_role;

-- Lowers the batch's active hold of one part by p_qty (a confirm or a write-off); a hold that reaches 0 ends as
-- fulfilled (used in boxes) or released (written off).
CREATE FUNCTION public.assembly_lower_hold(p_batch_id uuid, p_variant_id uuid, p_qty numeric, p_actor_id uuid, p_used boolean)
RETURNS void
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_res public.reservations%ROWTYPE;
BEGIN
  SELECT * INTO v_res FROM public.reservations
  WHERE assembly_batch_id = p_batch_id AND variant_id = p_variant_id AND status = 'active'
  FOR UPDATE;
  IF NOT FOUND OR v_res.quantity < p_qty THEN
    RAISE EXCEPTION 'More than the batch holds of part %', p_variant_id USING ERRCODE = 'ST133';
  END IF;
  PERFORM set_config('app.assembly_write', 'on', true);
  IF v_res.quantity = p_qty AND p_used THEN
    UPDATE public.reservations SET status = 'fulfilled', fulfilled_by = p_actor_id, fulfilled_at = now(), updated_at = now()
    WHERE id = v_res.id;
  ELSIF v_res.quantity = p_qty THEN
    UPDATE public.reservations
    SET status = 'released', released_by = p_actor_id, released_at = now(), release_reason = 'Written off while preparing',
        updated_at = now()
    WHERE id = v_res.id;
  ELSE
    UPDATE public.reservations SET quantity = quantity - p_qty, updated_at = now() WHERE id = v_res.id;
  END IF;
  PERFORM set_config('app.assembly_write', 'off', true);
END;
$function$;
REVOKE ALL ON FUNCTION public.assembly_lower_hold(uuid, uuid, numeric, uuid, boolean) FROM PUBLIC, anon, authenticated, store_api, service_role;

CREATE FUNCTION public.assembly_batch_json(p_batch_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT to_jsonb(ab) || jsonb_build_object('possible', public.assembly_batch_possible(ab.id))
  FROM public.assembly_batches ab WHERE ab.id = p_batch_id;
$function$;
REVOKE ALL ON FUNCTION public.assembly_batch_json(uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.assembly_batch_json(uuid) TO service_role;

CREATE FUNCTION public.plan_assembly_batch(
  p_box_product_id uuid, p_planned integer, p_ready_by date, p_assignee_id uuid, p_note text, p_actor_id uuid)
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
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_actor_id AND u.store_id = v_store AND u.role = 'admin') THEN
    RAISE EXCEPTION 'Only the owner plans a batch' USING ERRCODE = 'ST139';
  END IF;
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
REVOKE ALL ON FUNCTION public.plan_assembly_batch(uuid, integer, date, uuid, text, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.plan_assembly_batch(uuid, integer, date, uuid, text, uuid) TO service_role;

CREATE FUNCTION public.confirm_assembly(p_batch_id uuid, p_boxes integer, p_idempotency_key text, p_actor_id uuid)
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
  IF NOT EXISTS (SELECT 1 FROM public.users u
                 WHERE u.id = p_actor_id AND u.store_id = v_store AND u.role IN ('admin', 'staff')) THEN
    RAISE EXCEPTION 'Only the owner or a seller confirms boxes' USING ERRCODE = 'ST139';
  END IF;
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
REVOKE ALL ON FUNCTION public.confirm_assembly(uuid, integer, text, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.confirm_assembly(uuid, integer, text, uuid) TO service_role;

CREATE FUNCTION public.damage_assembly_part(
  p_batch_id uuid, p_variant_id uuid, p_quantity integer, p_note text, p_actor_id uuid)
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
  IF NOT EXISTS (SELECT 1 FROM public.users u
                 WHERE u.id = p_actor_id AND u.store_id = v_store AND u.role IN ('admin', 'staff')) THEN
    RAISE EXCEPTION 'Only the owner or a seller writes off a part' USING ERRCODE = 'ST139';
  END IF;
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
REVOKE ALL ON FUNCTION public.damage_assembly_part(uuid, uuid, integer, text, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.damage_assembly_part(uuid, uuid, integer, text, uuid) TO service_role;

CREATE FUNCTION public.end_assembly_batch(p_batch_id uuid, p_cancel boolean, p_actor_id uuid)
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
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_actor_id AND u.store_id = v_store AND u.role = 'admin') THEN
    RAISE EXCEPTION 'Only the owner closes or cancels a batch' USING ERRCODE = 'ST139';
  END IF;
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
REVOKE ALL ON FUNCTION public.end_assembly_batch(uuid, boolean, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.end_assembly_batch(uuid, boolean, uuid) TO service_role;
