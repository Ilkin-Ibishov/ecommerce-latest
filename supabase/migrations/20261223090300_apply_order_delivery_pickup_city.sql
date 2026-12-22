-- #508: apply_order_delivery takes a pickup order without a city, and gives the slot back when staff move an order
-- between pickup and delivery. Latest definition: 20261219130300_delivery_kind_functions.sql; same signature,
-- SECURITY DEFINER and grants. One order of checks changes: the method (DL002) is now looked up before the city (DL001).
-- Function only: no data changes.
-- Rollback: supabase/rollbacks/20261223090300_apply_order_delivery_pickup_city.down.sql
CREATE OR REPLACE FUNCTION public.apply_order_delivery(p_order uuid, p_city text, p_method uuid)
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

  SELECT m.id, m.name, m.price, m.free_over, m.reach_all, m.is_pickup, m.kind INTO v_method
  FROM public.delivery_methods AS m
  WHERE m.id = p_method AND m.store_id = v_order.store_id AND m.is_active;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery method not available: %', p_method USING ERRCODE = 'DL002';
  END IF;
  -- #508: pickup asks for no city; a city that is given is still checked.
  IF (p_city IS NULL AND NOT v_method.is_pickup) OR (p_city IS NOT NULL AND NOT public.is_delivery_city(p_city)) THEN
    RAISE EXCEPTION 'Unknown city: %', p_city USING ERRCODE = 'DL001';
  END IF;
  IF p_city IS NOT NULL AND NOT v_method.reach_all AND NOT EXISTS (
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
      delivery_kind = v_method.kind,
      delivery_fee_azn = v_fee,
      -- A slot is for pickup or for delivery: a change between them gives the place back, the hours stay readable.
      delivery_slot_id = CASE WHEN o.is_pickup = v_method.is_pickup THEN o.delivery_slot_id END
  WHERE o.id = p_order;
  RETURN v_fee;
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_order_delivery(uuid, text, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.apply_order_delivery(uuid, text, uuid) TO service_role;
