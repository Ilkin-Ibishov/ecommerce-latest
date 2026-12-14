-- S13 gift boxes (spec AC 9, rules §11 D): the owner breaks k prepared boxes back into parts. Boxes go out and
-- stocked parts come back, both as assembly_break movements costed by trg_cost_stock_movement (boxes out at the box
-- average, parts in at their own average now); service parts are used up. The assembly loss (box cost out − parts
-- value in) is kept on the assembly_breaks row. ST135: more boxes than the box's stock not held. ST139: not the
-- owner. New function only: the same on an empty database and on one with rows.
CREATE FUNCTION public.break_gift_boxes(p_box_product_id uuid, p_boxes integer, p_note text, p_actor_id uuid)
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
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_actor_id AND u.store_id = v_store AND u.role = 'admin') THEN
    RAISE EXCEPTION 'Only the owner breaks boxes' USING ERRCODE = 'ST139';
  END IF;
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
REVOKE ALL ON FUNCTION public.break_gift_boxes(uuid, integer, text, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.break_gift_boxes(uuid, integer, text, uuid) TO service_role;
