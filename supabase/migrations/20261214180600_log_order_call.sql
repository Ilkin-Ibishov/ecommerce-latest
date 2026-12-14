-- S9 (rules §4, design note §2): staff log a call to the customer. Refused on a finished order (OR003). An answered
-- call clears "confirm again" (confirmed_total), since the customer heard the new total. p_confirm (answered calls on a
-- pending order only, else OR004) also moves the order to phone_verified through set_order_status, which writes the
-- status history. Lock order: the order row first, as set_order_status.
CREATE FUNCTION public.log_order_call(
  p_order uuid,
  p_actor uuid,
  p_outcome text,
  p_confirm boolean,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_status public.order_status;
  v_store uuid;
  v_call public.order_calls;
  v_confirmed boolean := false;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  PERFORM public.assert_row_in_store('users', p_actor);

  SELECT o.status, o.store_id INTO v_status, v_store FROM public.orders AS o WHERE o.id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;
  IF v_status IN ('delivered'::public.order_status, 'cancelled'::public.order_status,
                  'refused_at_delivery'::public.order_status) THEN
    RAISE EXCEPTION 'Order % is % and takes no more calls', p_order, v_status USING ERRCODE = 'OR003';
  END IF;
  IF COALESCE(p_confirm, false)
     AND (p_outcome IS DISTINCT FROM 'answered' OR v_status <> 'pending'::public.order_status) THEN
    RAISE EXCEPTION 'Only an answered call confirms, and only a pending order' USING ERRCODE = 'OR004';
  END IF;

  INSERT INTO public.order_calls (store_id, order_id, outcome, note, called_by)
  VALUES (v_store, p_order, p_outcome, NULLIF(btrim(p_note), ''), p_actor)
  RETURNING * INTO v_call;

  IF p_outcome = 'answered' THEN
    UPDATE public.orders AS o SET confirmed_total = NULL WHERE o.id = p_order AND o.confirmed_total IS NOT NULL;
  END IF;

  IF COALESCE(p_confirm, false) THEN
    PERFORM public.set_order_status(p_order, 'phone_verified'::public.order_status, p_actor, NULL);
    v_confirmed := true;
  END IF;

  RETURN to_jsonb(v_call) || jsonb_build_object('confirmed', v_confirmed);
END;
$function$;

REVOKE ALL ON FUNCTION public.log_order_call(uuid, uuid, text, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.log_order_call(uuid, uuid, text, boolean, text) TO service_role, store_api;
