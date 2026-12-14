-- S7 follow-up (#345; rules 06-money D "Courier cash"): assign_order_courier (S10, 20261215140800) replaced with the
-- same signature, SECURITY DEFINER and grants. New: a courier whose cash debt (courier_cash_debts) is over the
-- store's courier_debt_limit gets no new order with cash to collect (ST145); an order fully paid by transfer, or
-- one kept with the same courier, is not blocked. Function only: no data changes.
CREATE OR REPLACE FUNCTION public.assign_order_courier(p_order uuid, p_courier uuid, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_role text;
  v_limit numeric;
  v_debt numeric;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  PERFORM public.assert_row_in_store('users', p_courier);
  PERFORM public.assert_row_in_store('users', p_actor);

  SELECT o.store_id, o.status, o.courier_id, o.is_pickup INTO v_order
  FROM public.orders AS o WHERE o.id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;

  SELECT u.role INTO v_role FROM public.users AS u WHERE u.id = p_courier AND u.store_id = v_order.store_id;
  IF v_role IS DISTINCT FROM 'courier' THEN
    RAISE EXCEPTION 'Not a courier of this store: %', p_courier USING ERRCODE = 'DL020';
  END IF;
  IF v_order.is_pickup THEN
    RAISE EXCEPTION 'A pickup order takes no courier' USING ERRCODE = 'DL021';
  END IF;

  -- S7 (#345): a courier whose cash debt is over the store's limit gets no new order with cash to collect.
  IF p_courier IS DISTINCT FROM v_order.courier_id
     AND EXISTS (SELECT 1 FROM public.order_marks m WHERE m.order_id = p_order AND m.to_collect > 0) THEN
    SELECT s.courier_debt_limit INTO v_limit FROM public.counter_settings_effective(v_order.store_id) s;
    SELECT d.balance INTO v_debt FROM public.courier_cash_debts(v_order.store_id) d WHERE d.courier_id = p_courier;
    IF COALESCE(v_debt, 0) > COALESCE(v_limit, 200) THEN
      RAISE EXCEPTION 'This courier owes % AZN, over the store''s limit of % AZN', v_debt, COALESCE(v_limit, 200)
        USING ERRCODE = 'ST145';
    END IF;
  END IF;

  IF v_order.status = 'phone_verified'::public.order_status THEN
    UPDATE public.orders AS o SET courier_id = p_courier WHERE o.id = p_order;
    PERFORM 1 FROM public.set_order_status(p_order, 'courier_assigned'::public.order_status, p_actor, NULL);
  ELSIF v_order.status = 'courier_assigned'::public.order_status THEN
    UPDATE public.orders AS o SET courier_id = p_courier
    WHERE o.id = p_order AND o.courier_id IS DISTINCT FROM p_courier;
  ELSE
    RAISE EXCEPTION 'Order % is % and its courier cannot be set', p_order, v_order.status USING ERRCODE = 'DL022';
  END IF;

  RETURN jsonb_build_object(
    'old_status', v_order.status::text,
    'new_status', 'courier_assigned',
    'old_courier_id', v_order.courier_id,
    'courier_id', p_courier
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.assign_order_courier(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_order_courier(uuid, uuid, uuid) TO service_role, store_api;
