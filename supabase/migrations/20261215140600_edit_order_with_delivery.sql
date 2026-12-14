-- S10 (docs/archive/design-notes/s10-delivery.md §3, rules §4): an edit before a courier on an order that has a delivery
-- method, or one that names a new city or method. Keeps the total the customer agreed to, runs edit_order
-- (20261214180500, unchanged, with the fee left alone), then re-applies the delivery with the new or current city and
-- method (the goods may have crossed "free over", so the fee is computed again) and sets or clears the "confirm
-- again" mark against the agreed total. An order whose method was deleted needs a method again (DL002).
-- Returns edit_order's answer with old_total from before the edit, the final total, the fee and the mark.
-- Lock order: the order row first, then what edit_order locks. Function only: no data changes.
CREATE FUNCTION public.edit_order_with_delivery(
  p_order uuid,
  p_actor uuid,
  p_contact jsonb,
  p_items jsonb,
  p_subtotal numeric,
  p_discount numeric,
  p_city text,
  p_method uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_fee numeric;
  v_total numeric;
  v_reconfirm boolean;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  SELECT o.status, o.total_azn, o.confirmed_total, o.city, o.delivery_method_id INTO v_order
  FROM public.orders AS o WHERE o.id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;

  PERFORM public.edit_order(p_order, p_actor, p_contact, p_items, p_subtotal, p_discount, false, NULL);
  v_fee := public.apply_order_delivery(p_order, COALESCE(p_city, v_order.city),
                                       COALESCE(p_method, v_order.delivery_method_id));
  v_reconfirm := public.order_delivery_mark(p_order, COALESCE(v_order.confirmed_total, v_order.total_azn));
  SELECT o.total_azn INTO v_total FROM public.orders AS o WHERE o.id = p_order;

  RETURN jsonb_build_object(
    'status', v_order.status::text,
    'old_total', v_order.total_azn,
    'new_total', v_total,
    'delivery_fee', v_fee,
    'reconfirm', v_reconfirm
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.edit_order_with_delivery(uuid, uuid, jsonb, jsonb, numeric, numeric, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.edit_order_with_delivery(uuid, uuid, jsonb, jsonb, numeric, numeric, text, uuid)
  TO service_role, store_api;
