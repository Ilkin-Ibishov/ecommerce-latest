-- S10 (docs/archive/design-notes/s10-delivery.md §2, §3): the fee rule and the internal steps every order path shares.
--   delivery_fee_for(price, free_over, goods): the price, or 0 when free_over is set and the goods after discount
--     reach it. The same rule is in @workspace/order-pricing for the screens; this one is the authority.
--   apply_order_delivery(order, city, method): checks the city (DL001), the method active in the order's store
--     (DL002) and that it reaches the city (DL003), then copies city, method, name, pickup flag and fee onto the order;
--     the total trigger recomputes the total. Only before a courier (OR001). The caller holds the order row lock.
--   order_delivery_mark(order, agreed): the S9 "confirm again" rule after a change (as edit_order, 20261214180500):
--     a phone_verified order whose total is above the total the customer agreed to keeps it in confirmed_total;
--     otherwise the mark is cleared.
-- Internal: no client role executes the last two. Functions only: no data changes.
CREATE FUNCTION public.delivery_fee_for(p_price numeric, p_free_over numeric, p_goods numeric)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $function$
  SELECT CASE WHEN p_free_over IS NOT NULL AND p_goods >= p_free_over THEN 0::numeric ELSE p_price END;
$function$;

REVOKE ALL ON FUNCTION public.delivery_fee_for(numeric, numeric, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delivery_fee_for(numeric, numeric, numeric) TO service_role, store_api;

CREATE FUNCTION public.apply_order_delivery(p_order uuid, p_city text, p_method uuid)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_method record;
  v_fee numeric;
BEGIN
  SELECT o.store_id, o.status, o.subtotal_azn, o.discount_azn INTO v_order
  FROM public.orders AS o WHERE o.id = p_order;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;
  IF v_order.status NOT IN ('pending'::public.order_status, 'phone_verified'::public.order_status) THEN
    RAISE EXCEPTION 'The delivery can only change before a courier is assigned' USING ERRCODE = 'OR001';
  END IF;
  IF p_city IS NULL OR NOT public.is_delivery_city(p_city) THEN
    RAISE EXCEPTION 'Unknown city: %', p_city USING ERRCODE = 'DL001';
  END IF;

  SELECT m.id, m.name, m.price, m.free_over, m.reach_all, m.is_pickup INTO v_method
  FROM public.delivery_methods AS m
  WHERE m.id = p_method AND m.store_id = v_order.store_id AND m.is_active;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery method not available: %', p_method USING ERRCODE = 'DL002';
  END IF;
  IF NOT v_method.reach_all AND NOT EXISTS (
       SELECT 1 FROM public.delivery_method_cities AS dc WHERE dc.method_id = v_method.id AND dc.city = p_city) THEN
    RAISE EXCEPTION 'Delivery method % does not reach %', v_method.name, p_city USING ERRCODE = 'DL003';
  END IF;

  v_fee := public.delivery_fee_for(v_method.price, v_method.free_over,
                                   v_order.subtotal_azn - COALESCE(v_order.discount_azn, 0));
  UPDATE public.orders AS o
  SET city = p_city,
      delivery_method_id = v_method.id,
      delivery_method_name = v_method.name,
      is_pickup = v_method.is_pickup,
      delivery_fee_azn = v_fee
  WHERE o.id = p_order;
  RETURN v_fee;
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_order_delivery(uuid, text, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.apply_order_delivery(uuid, text, uuid) TO service_role;

CREATE FUNCTION public.order_delivery_mark(p_order uuid, p_agreed numeric)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_status public.order_status;
  v_total numeric;
BEGIN
  SELECT o.status, o.total_azn INTO v_status, v_total FROM public.orders AS o WHERE o.id = p_order;
  IF v_status = 'phone_verified'::public.order_status AND v_total > p_agreed THEN
    UPDATE public.orders AS o SET confirmed_total = p_agreed WHERE o.id = p_order;
    RETURN true;
  END IF;
  UPDATE public.orders AS o SET confirmed_total = NULL WHERE o.id = p_order AND o.confirmed_total IS NOT NULL;
  RETURN false;
END;
$function$;

REVOKE ALL ON FUNCTION public.order_delivery_mark(uuid, numeric) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.order_delivery_mark(uuid, numeric) TO service_role;
