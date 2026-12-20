-- #499 (BR-20, AU-07): change the lines of a preparing or ready_for_dispatch order when an item is missing or damaged
-- at packing, with the customer's yes and a reason. Lines only: contact and delivery stay as they are.
--   preparing: the holds are still active, so edit_order releases and takes them again as before.
--   ready_for_dispatch: the stock already left at assign_order_stock (online_sale). Every unit the order took comes
--     back first (customer_return on the order, at the cost its line kept), edit_order changes the lines and holds
--     them again, and assign_order_stock takes the new lines out. Net, the stock moves only by the change.
--   Units that left the order: back on the shelf when the customer changed their mind, written off (lost or damaged,
--     shown on the loss report) when they were missing or damaged.
-- The fee follows the order's delivery method (its price and "free over", the same rule as apply_order_delivery) or the
-- fee the API priced by the store's fee rule; a raised total asks the customer by phone again (confirmed_total), and
-- the order does not leave until they agree (guard_order_reconfirm). Refused once the goods went out with a courier
-- (an attempt or courier units, OR018). The reason, the stock reason and both totals go to the audit log.

CREATE OR REPLACE FUNCTION public.edit_packed_order(
  p_order uuid,
  p_actor uuid,
  p_items jsonb,
  p_subtotal numeric,
  p_discount numeric,
  p_set_fee boolean,
  p_fee numeric,
  p_reason text,
  p_stock_reason text
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_before jsonb;
  v_agreed numeric(10,2);
  v_method record;
  v_fee numeric;
  v_total numeric(10,2);
  v_reconfirm boolean := false;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  PERFORM public.assert_row_in_store('users', p_actor);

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
  IF p_items IS NULL THEN
    RAISE EXCEPTION 'A change at packing changes the lines' USING ERRCODE = '22023';
  END IF;
  IF v_reason IS NULL OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'A change at packing needs a reason of at most 500 characters' USING ERRCODE = 'OR017';
  END IF;
  IF p_stock_reason IS NULL OR p_stock_reason NOT IN ('missing', 'damaged', 'customer_change') THEN
    RAISE EXCEPTION 'Unknown stock reason: %', p_stock_reason USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.order_delivery_attempts AS a WHERE a.order_id = p_order)
     OR EXISTS (SELECT 1 FROM public.order_courier_events AS e WHERE e.order_id = p_order) THEN
    RAISE EXCEPTION 'The goods of order % already went out with a courier', p_order USING ERRCODE = 'OR018';
  END IF;

  v_agreed := COALESCE(v_order.confirmed_total, v_order.total_azn);
  SELECT COALESCE(jsonb_object_agg(s.variant_id::text, s.qty), '{}'::jsonb) INTO v_before
  FROM (SELECT l.variant_id, sum(l.quantity) AS qty
        FROM public.order_item_variants(p_order) AS l WHERE l.track_stock GROUP BY l.variant_id) AS s;

  IF v_order.status = 'ready_for_dispatch'::public.order_status THEN
    PERFORM 1 FROM public.product_variants AS pv
    WHERE pv.id IN (SELECT l.variant_id FROM public.order_item_variants(p_order) AS l WHERE l.track_stock)
    ORDER BY pv.id
    FOR UPDATE;
    INSERT INTO public.stock_movements (
      store_id, variant_id, quantity_delta, reason, reference_type, reference_id, actor_id, note
    )
    SELECT v_order.store_id, l.variant_id, l.quantity, 'customer_return', 'order', p_order::text, p_actor,
           'packing edit: back before the change'
    FROM public.order_item_variants(p_order) AS l
    WHERE l.track_stock
    ORDER BY l.variant_id, l.item_id;
    -- The taken holds stay as history without the line link; edit_order holds the new lines again.
    UPDATE public.reservations AS r SET order_item_id = NULL, updated_at = now()
    WHERE r.order_item_id IN (SELECT oi.id FROM public.order_items AS oi WHERE oi.order_id = p_order)
      AND r.status = 'fulfilled';
  END IF;

  PERFORM set_config('app.packing_edit', p_order::text, true);
  PERFORM public.edit_order(p_order, p_actor, NULL, p_items, p_subtotal, p_discount,
                            COALESCE(p_set_fee, false) AND v_order.delivery_method_id IS NULL, p_fee);
  PERFORM set_config('app.packing_edit', '', true);

  IF v_order.delivery_method_id IS NOT NULL THEN
    SELECT m.price, m.free_over INTO v_method
    FROM public.delivery_methods AS m WHERE m.id = v_order.delivery_method_id AND m.store_id = v_order.store_id;
    IF FOUND THEN
      SELECT public.delivery_fee_for(v_method.price, v_method.free_over, o.subtotal_azn - COALESCE(o.discount_azn, 0))
      INTO v_fee FROM public.orders AS o WHERE o.id = p_order;
      UPDATE public.orders AS o SET delivery_fee_azn = v_fee WHERE o.id = p_order;
    END IF;
  END IF;

  IF v_order.status = 'ready_for_dispatch'::public.order_status THEN
    PERFORM public.assign_order_stock(p_order, v_order.store_id, p_actor);
  END IF;

  IF p_stock_reason IN ('missing', 'damaged') THEN
    INSERT INTO public.stock_movements (
      store_id, variant_id, quantity_delta, reason, reference_type, reference_id, actor_id, note
    )
    SELECT v_order.store_id, b.key::uuid, -(b.value::numeric - COALESCE(a.qty, 0)), 'damage_write_off', 'order',
           p_order::text, p_actor,
           CASE WHEN p_stock_reason = 'missing' THEN 'lost' ELSE 'damaged' END || ': packing edit'
    FROM jsonb_each_text(v_before) AS b
    LEFT JOIN (SELECT l.variant_id, sum(l.quantity) AS qty
               FROM public.order_item_variants(p_order) AS l WHERE l.track_stock GROUP BY l.variant_id) AS a
      ON a.variant_id = b.key::uuid
    WHERE b.value::numeric > COALESCE(a.qty, 0)
    ORDER BY b.key;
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

  RETURN jsonb_build_object(
    'status', v_order.status::text,
    'old_total', v_order.total_azn,
    'new_total', v_total,
    'delivery_fee', v_fee,
    'reconfirm', v_reconfirm
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.edit_packed_order(uuid, uuid, jsonb, numeric, numeric, boolean, numeric, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.edit_packed_order(uuid, uuid, jsonb, numeric, numeric, boolean, numeric, text, text)
  TO service_role, store_api;
