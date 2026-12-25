-- #287 G1: a gift order is placed exactly like any online order (place_order, or place_order_with_delivery on a store
-- with delivery methods) and its gift row is written in the same transaction, so an order never exists without the
-- recipient the buyer typed. Refused when the store has the gift module off (OR027), when the gift asks for what the
-- store does not allow (OR028) and for a pickup order, which has no recipient address (OR029).
CREATE FUNCTION public.place_recipient_order(
  p_order_id uuid, p_user_id uuid, p_customer_name text, p_customer_phone text, p_delivery_address text,
  p_subtotal numeric, p_discount numeric, p_total numeric, p_items jsonb, p_recipient jsonb,
  p_city text DEFAULT NULL, p_method uuid DEFAULT NULL, p_notes text DEFAULT NULL,
  p_delivery_fee numeric DEFAULT NULL, p_coupon_id uuid DEFAULT NULL, p_address jsonb DEFAULT NULL,
  p_schedule jsonb DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid;
  v_pickup boolean;
  v_payer text := COALESCE(NULLIF(btrim(p_recipient->>'payer'), ''), 'sender');
  v_call text := COALESCE(NULLIF(btrim(p_recipient->>'call_first'), ''), 'sender');
  v_hide boolean;
BEGIN
  IF p_recipient IS NULL OR jsonb_typeof(p_recipient) <> 'object' THEN
    RAISE EXCEPTION 'recipient_details_required' USING ERRCODE = 'OR028';
  END IF;
  IF v_payer NOT IN ('sender', 'recipient') OR v_call NOT IN ('sender', 'recipient') THEN
    RAISE EXCEPTION 'recipient_choice_unknown' USING ERRCODE = 'OR028';
  END IF;

  IF p_method IS NULL THEN
    PERFORM public.place_order(p_order_id, p_user_id, p_customer_name, p_customer_phone, p_delivery_address,
      p_subtotal, p_discount, p_total, p_items, p_notes, p_delivery_fee, p_coupon_id, p_address);
  ELSE
    PERFORM public.place_order_with_delivery(p_order_id, p_user_id, p_customer_name, p_customer_phone,
      p_delivery_address, p_subtotal, p_discount, p_total, p_items, p_city, p_method, p_notes, p_delivery_fee,
      p_coupon_id, p_address, p_schedule);
  END IF;

  SELECT o.store_id, o.is_pickup INTO v_store, v_pickup FROM public.orders AS o WHERE o.id = p_order_id;
  IF NOT public.recipient_orders_enabled(v_store) THEN
    RAISE EXCEPTION 'recipient_orders_off' USING ERRCODE = 'OR027';
  END IF;
  IF v_pickup THEN
    RAISE EXCEPTION 'recipient_needs_delivery' USING ERRCODE = 'OR029';
  END IF;
  IF v_payer = 'recipient' AND NOT public.recipient_pays_enabled(v_store) THEN
    RAISE EXCEPTION 'recipient_cannot_pay' USING ERRCODE = 'OR028';
  END IF;
  -- Hidden unless the buyer turned it off; never hidden when the recipient pays.
  v_hide := v_payer = 'sender' AND COALESCE((p_recipient->>'hide_prices')::boolean, true);

  INSERT INTO public.order_recipients (order_id, store_id, recipient_name, recipient_phone, card_text, card_from,
    hide_prices, payer, call_first)
  VALUES (p_order_id, v_store, btrim(p_recipient->>'recipient_name'), btrim(p_recipient->>'recipient_phone'),
    NULLIF(btrim(p_recipient->>'card_text'), ''), NULLIF(btrim(p_recipient->>'card_from'), ''), v_hide, v_payer, v_call);
  RETURN p_order_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.place_recipient_order(uuid, uuid, text, text, text, numeric, numeric, numeric, jsonb, jsonb,
  text, uuid, text, numeric, uuid, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_recipient_order(uuid, uuid, text, text, text, numeric, numeric, numeric, jsonb, jsonb,
  text, uuid, text, numeric, uuid, jsonb, jsonb) TO service_role, store_api;
