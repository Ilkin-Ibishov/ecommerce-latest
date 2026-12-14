-- S10 (docs/archive/design-notes/s10-delivery.md §3, rules §4): an online or manual order on a store with delivery methods.
-- Each wrapper runs the existing function unchanged (place_order 20261214100400, place_manual_order 20261214180400,
-- with the fee the API quoted), then apply_order_delivery copies city, method and the computed fee onto the order in
-- the same transaction. A fee that differs from the quoted one means the quote is stale (DL004): everything rolls
-- back and the API answers with the new prices. Functions only: no data changes.
CREATE FUNCTION public.place_order_with_delivery(
  p_order_id uuid,
  p_user_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_delivery_address text,
  p_subtotal numeric,
  p_discount numeric,
  p_total numeric,
  p_items jsonb,
  p_city text,
  p_method uuid,
  p_notes text DEFAULT NULL,
  p_delivery_fee numeric DEFAULT NULL,
  p_coupon_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_fee numeric;
BEGIN
  PERFORM public.place_order(p_order_id, p_user_id, p_customer_name, p_customer_phone, p_delivery_address,
    p_subtotal, p_discount, p_total, p_items, p_notes, p_delivery_fee, p_coupon_id);
  v_fee := public.apply_order_delivery(p_order_id, p_city, p_method);
  IF v_fee IS DISTINCT FROM p_delivery_fee THEN
    RAISE EXCEPTION 'The delivery fee is now %', v_fee USING ERRCODE = 'DL004';
  END IF;
  RETURN p_order_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.place_order_with_delivery(uuid, uuid, text, text, text, numeric, numeric, numeric, jsonb,
  text, uuid, text, numeric, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_order_with_delivery(uuid, uuid, text, text, text, numeric, numeric, numeric,
  jsonb, text, uuid, text, numeric, uuid) TO service_role, store_api;

CREATE FUNCTION public.place_manual_order_with_delivery(
  p_order_id uuid,
  p_actor uuid,
  p_source text,
  p_customer_name text,
  p_customer_phone text,
  p_delivery_address text,
  p_subtotal numeric,
  p_items jsonb,
  p_city text,
  p_method uuid,
  p_user_id uuid DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_delivery_fee numeric DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_fee numeric;
BEGIN
  PERFORM public.place_manual_order(p_order_id, p_actor, p_source, p_customer_name, p_customer_phone,
    p_delivery_address, p_subtotal, p_items, p_user_id, p_notes, p_delivery_fee);
  v_fee := public.apply_order_delivery(p_order_id, p_city, p_method);
  IF v_fee IS DISTINCT FROM p_delivery_fee THEN
    RAISE EXCEPTION 'The delivery fee is now %', v_fee USING ERRCODE = 'DL004';
  END IF;
  RETURN p_order_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.place_manual_order_with_delivery(uuid, uuid, text, text, text, text, numeric, jsonb,
  text, uuid, uuid, text, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_manual_order_with_delivery(uuid, uuid, text, text, text, text, numeric, jsonb,
  text, uuid, uuid, text, numeric) TO service_role, store_api;
