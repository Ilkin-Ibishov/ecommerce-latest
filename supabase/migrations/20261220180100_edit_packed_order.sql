-- #499 (BR-20, AU-07): the owner changes the lines of a preparing or ready_for_dispatch order when an item is missing
-- or damaged at packing, with the customer's yes and a reason (OR017). Lines only; contact and delivery stay.
--   preparing: edit_order releases the holds and takes them again, as before.
--   ready_for_dispatch: the units are already out (online_sale). Only the difference per variant moves: fewer units
--     come back (customer_return at the cost their sale went out at), more units go out (online_sale, checked
--     against on hand minus other orders' holds, ST014). Units that stay are not touched, so the average cost holds.
--   Units that left the order were missing or damaged: they are written off (note lost: or damaged:, loss report).
-- Owner only (OR019): a seller does not write stock off (roles table). Refused once the goods went out with a courier
-- (OR018). The fee follows the order's own method (its price and "free over"), else the fee the API priced by the
-- store's rule; a raised total sets confirmed_total and the order waits for the customer's yes. One audit row.

CREATE OR REPLACE FUNCTION public.edit_packed_order(
  p_order uuid, p_actor uuid, p_items jsonb, p_subtotal numeric, p_discount numeric, p_set_fee boolean, p_fee numeric,
  p_reason text, p_stock_reason text
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_ready boolean;
  v_before jsonb;
  v_after jsonb;
  v_short record;
  v_method record;
  v_fee numeric;
  v_agreed numeric(10,2);
  v_total numeric(10,2);
  v_reconfirm boolean := false;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  PERFORM public.assert_row_in_store('users', p_actor);
  IF NOT EXISTS (SELECT 1 FROM public.users AS u WHERE u.id = p_actor AND u.role = 'admin') THEN
    RAISE EXCEPTION 'Only the owner changes an order at packing' USING ERRCODE = 'OR019';
  END IF;

  SELECT o.id, o.store_id, o.status, o.total_azn, o.confirmed_total, o.delivery_method_id, o.stock_taken_at_placement
  INTO v_order
  FROM public.orders AS o WHERE o.id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;
  IF v_order.status NOT IN ('preparing'::public.order_status, 'ready_for_dispatch'::public.order_status) THEN
    RAISE EXCEPTION 'Order % is % and is not being packed', p_order, v_order.status USING ERRCODE = 'OR001';
  END IF;
  IF v_order.stock_taken_at_placement THEN
    RAISE EXCEPTION 'The lines of an order placed before S4 are not edited' USING ERRCODE = 'OR002';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'A change at packing changes the lines' USING ERRCODE = '22023';
  END IF;
  IF v_reason IS NULL OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'A change at packing needs a reason of at most 500 characters' USING ERRCODE = 'OR017';
  END IF;
  IF p_stock_reason IS NULL OR p_stock_reason NOT IN ('missing', 'damaged') THEN
    RAISE EXCEPTION 'Unknown stock reason: %', p_stock_reason USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.order_delivery_attempts AS a WHERE a.order_id = p_order)
     OR EXISTS (SELECT 1 FROM public.order_courier_events AS e WHERE e.order_id = p_order) THEN
    RAISE EXCEPTION 'The goods of order % already went out with a courier', p_order USING ERRCODE = 'OR018';
  END IF;
  v_ready := v_order.status = 'ready_for_dispatch'::public.order_status;
  v_agreed := COALESCE(v_order.confirmed_total, v_order.total_azn);

  -- The old and new variants, locked once in id order (edit_order locks the same set again).
  PERFORM 1 FROM public.product_variants AS pv
  WHERE pv.id IN (
    SELECT l.variant_id FROM public.order_item_variants(p_order) AS l
    UNION
    SELECT COALESCE(
      (SELECT v.id FROM public.product_variants AS v WHERE v.id::text = i->>'variant_id'),
      (SELECT v.id FROM public.product_variants AS v
       WHERE v.product_id::text = coalesce(i->>'variant_id', i->>'product_id') AND v.is_default LIMIT 1))
    FROM jsonb_array_elements(p_items) AS i WHERE NOT i ? 'item_id')
  ORDER BY pv.id
  FOR UPDATE;

  -- Units per variant before: what a ready order holds out of stock (its sales net of returns), else its lines.
  IF v_ready THEN
    SELECT COALESCE(jsonb_object_agg(s.variant_id::text, s.qty), '{}'::jsonb) INTO v_before
    FROM (SELECT sm.variant_id, -sum(sm.quantity_delta) AS qty FROM public.stock_movements AS sm
          WHERE sm.reference_type = 'order' AND sm.reference_id = p_order::text
            AND sm.reason IN ('online_sale', 'customer_return')
          GROUP BY sm.variant_id HAVING -sum(sm.quantity_delta) > 0) AS s;
  ELSE
    SELECT COALESCE(jsonb_object_agg(s.variant_id::text, s.qty), '{}'::jsonb) INTO v_before
    FROM (SELECT l.variant_id, sum(l.quantity) AS qty
          FROM public.order_item_variants(p_order) AS l WHERE l.track_stock GROUP BY l.variant_id) AS s;
  END IF;

  PERFORM set_config('app.packing_edit', p_order::text, true);
  PERFORM public.edit_order(p_order, p_actor, NULL, p_items, p_subtotal, p_discount,
                            COALESCE(p_set_fee, false) AND v_order.delivery_method_id IS NULL, p_fee);
  PERFORM set_config('app.packing_edit', '', true);

  SELECT COALESCE(jsonb_object_agg(s.variant_id::text, s.qty), '{}'::jsonb) INTO v_after
  FROM (SELECT l.variant_id, sum(l.quantity) AS qty
        FROM public.order_item_variants(p_order) AS l WHERE l.track_stock GROUP BY l.variant_id) AS s;

  IF v_ready THEN
    INSERT INTO public.stock_movements (
      store_id, variant_id, quantity_delta, reason, reference_type, reference_id, actor_id, note, correlation_id
    )
    SELECT v_order.store_id, b.key::uuid, b.value::numeric - COALESCE((v_after->>b.key)::numeric, 0), 'customer_return',
           'order', p_order::text, p_actor, 'packing edit',
           (SELECT sm.id FROM public.stock_movements AS sm
            WHERE sm.reference_type = 'order' AND sm.reference_id = p_order::text AND sm.reason = 'online_sale'
              AND sm.variant_id = b.key::uuid AND sm.quantity_delta < 0
            ORDER BY sm.created_at DESC, sm.id DESC LIMIT 1)
    FROM jsonb_each_text(v_before) AS b
    JOIN public.product_variants AS pv ON pv.id = b.key::uuid AND pv.track_stock
    WHERE b.value::numeric > COALESCE((v_after->>b.key)::numeric, 0)
    ORDER BY b.key;

    SELECT a.key::uuid AS variant_id, GREATEST(0, pv.on_hand - COALESCE(res.qty, 0)) AS available,
           a.value::numeric - COALESCE((v_before->>a.key)::numeric, 0) AS need
    INTO v_short
    FROM jsonb_each_text(v_after) AS a
    JOIN public.product_variants AS pv ON pv.id = a.key::uuid
    LEFT JOIN LATERAL (SELECT sum(r.quantity) AS qty FROM public.reservations AS r
                       WHERE r.variant_id = pv.id AND r.status = 'active') AS res ON true
    WHERE a.value::numeric > COALESCE((v_before->>a.key)::numeric, 0)
      AND pv.on_hand - COALESCE(res.qty, 0) < a.value::numeric - COALESCE((v_before->>a.key)::numeric, 0)
    ORDER BY a.key
    LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'Insufficient available stock for variant % (available: %, requested: %)',
        v_short.variant_id, v_short.available, v_short.need USING ERRCODE = 'ST014';
    END IF;
    INSERT INTO public.stock_movements (
      store_id, variant_id, quantity_delta, reason, reference_type, reference_id, actor_id
    )
    SELECT v_order.store_id, a.key::uuid, -(a.value::numeric - COALESCE((v_before->>a.key)::numeric, 0)), 'online_sale',
           'order', p_order::text, p_actor
    FROM jsonb_each_text(v_after) AS a
    WHERE a.value::numeric > COALESCE((v_before->>a.key)::numeric, 0)
    ORDER BY a.key;
  END IF;

  -- The units that left the order were missing or damaged: written off.
  INSERT INTO public.stock_movements (
    store_id, variant_id, quantity_delta, reason, reference_type, reference_id, actor_id, note
  )
  SELECT v_order.store_id, b.key::uuid, -(b.value::numeric - COALESCE((v_after->>b.key)::numeric, 0)), 'damage_write_off',
         'order', p_order::text, p_actor,
         CASE WHEN p_stock_reason = 'missing' THEN 'lost' ELSE 'damaged' END || ': packing edit'
  FROM jsonb_each_text(v_before) AS b
  JOIN public.product_variants AS pv ON pv.id = b.key::uuid AND pv.track_stock
  WHERE b.value::numeric > COALESCE((v_after->>b.key)::numeric, 0)
  ORDER BY b.key;

  IF v_order.delivery_method_id IS NOT NULL THEN
    SELECT m.price, m.free_over INTO v_method
    FROM public.delivery_methods AS m WHERE m.id = v_order.delivery_method_id AND m.store_id = v_order.store_id;
    IF FOUND THEN
      SELECT public.delivery_fee_for(v_method.price, v_method.free_over, o.subtotal_azn - COALESCE(o.discount_azn, 0))
      INTO v_fee FROM public.orders AS o WHERE o.id = p_order;
      UPDATE public.orders AS o SET delivery_fee_azn = v_fee WHERE o.id = p_order;
    END IF;
  END IF;

  SELECT o.total_azn, o.delivery_fee_azn INTO v_total, v_fee FROM public.orders AS o WHERE o.id = p_order;
  IF v_total > v_agreed THEN
    UPDATE public.orders AS o SET confirmed_total = v_agreed WHERE o.id = p_order;
    v_reconfirm := true;
  ELSE
    UPDATE public.orders AS o SET confirmed_total = NULL WHERE o.id = p_order AND o.confirmed_total IS NOT NULL;
  END IF;

  INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
  VALUES (v_order.store_id, p_actor, 'packing_edit', 'order', p_order, jsonb_build_object(
    'status', v_order.status::text, 'reason', v_reason, 'stock_reason', p_stock_reason,
    'old_total', v_order.total_azn, 'new_total', v_total, 'lines', jsonb_array_length(p_items)));

  RETURN jsonb_build_object('status', v_order.status::text, 'old_total', v_order.total_azn, 'new_total', v_total,
                            'delivery_fee', v_fee, 'reconfirm', v_reconfirm);
END;
$function$;

REVOKE ALL ON FUNCTION public.edit_packed_order(uuid, uuid, jsonb, numeric, numeric, boolean, numeric, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.edit_packed_order(uuid, uuid, jsonb, numeric, numeric, boolean, numeric, text, text)
  TO service_role, store_api;
