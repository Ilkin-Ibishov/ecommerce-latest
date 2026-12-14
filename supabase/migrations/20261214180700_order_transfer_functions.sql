-- S9 (rules §4 and §6, design note §2): "paid, transfer". Staff record a card-to-card or bank transfer the customer
-- made, from pending to shipped (OR005); the transfers that are not voided cannot sum above the order total (OR006).
-- The courier then collects only what is left. Only the owner voids a transfer, with a reason (the API checks the
-- role; the table trigger refuses a second void, OR007). Lock order: the order row first.
CREATE FUNCTION public.record_order_transfer(
  p_order uuid,
  p_actor uuid,
  p_amount numeric,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_paid numeric;
  v_row public.order_transfers;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  PERFORM public.assert_row_in_store('users', p_actor);

  SELECT o.status, o.total_azn, o.store_id INTO v_order FROM public.orders AS o WHERE o.id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;
  IF v_order.status NOT IN ('pending'::public.order_status, 'phone_verified'::public.order_status,
                            'courier_assigned'::public.order_status, 'shipped'::public.order_status) THEN
    RAISE EXCEPTION 'Order % is % and takes no transfer', p_order, v_order.status USING ERRCODE = 'OR005';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount, 2) THEN
    RAISE EXCEPTION 'A transfer is a positive amount in qəpik' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(sum(t.amount), 0) INTO v_paid
  FROM public.order_transfers AS t WHERE t.order_id = p_order AND t.voided_at IS NULL;
  IF v_paid + p_amount > v_order.total_azn THEN
    RAISE EXCEPTION 'Transfers % would pass the order total %', v_paid + p_amount, v_order.total_azn
      USING ERRCODE = 'OR006';
  END IF;

  INSERT INTO public.order_transfers (store_id, order_id, amount, note, recorded_by)
  VALUES (v_order.store_id, p_order, p_amount, NULLIF(btrim(p_note), ''), p_actor)
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$function$;

CREATE FUNCTION public.void_order_transfer(
  p_order uuid,
  p_transfer uuid,
  p_actor uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_order uuid;
  v_row public.order_transfers;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('order_transfers', p_transfer);
  PERFORM public.assert_row_in_store('users', p_actor);
  IF COALESCE(btrim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'A void needs a reason' USING ERRCODE = '22023';
  END IF;

  PERFORM public.assert_row_in_store('orders', p_order);
  SELECT t.order_id INTO v_order FROM public.order_transfers AS t WHERE t.id = p_transfer AND t.order_id = p_order;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfer not found: %', p_transfer USING ERRCODE = 'OR012';
  END IF;
  PERFORM 1 FROM public.orders AS o WHERE o.id = v_order FOR UPDATE;

  UPDATE public.order_transfers AS t
  SET voided_at = now(), voided_by = p_actor, void_reason = btrim(p_reason)
  WHERE t.id = p_transfer
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$function$;

REVOKE ALL ON FUNCTION public.record_order_transfer(uuid, uuid, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_order_transfer(uuid, uuid, numeric, text) TO service_role, store_api;
REVOKE ALL ON FUNCTION public.void_order_transfer(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.void_order_transfer(uuid, uuid, uuid, text) TO service_role, store_api;
