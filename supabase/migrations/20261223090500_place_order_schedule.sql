-- #508: the two placement functions of stores with delivery methods take the customer's time answer as a last argument,
-- p_schedule jsonb DEFAULT NULL, and write it through apply_order_schedule in their transaction. A new argument is a new
-- signature, so each is dropped and created again from its latest body (20261219140200_place_order_address.sql), with
-- the same SECURITY DEFINER, search_path and grants. Callers that leave p_schedule out behave as before.
-- place_order and place_manual_order are not touched. Functions only: no data changes.
-- Rollback: supabase/rollbacks/20261223090500_place_order_schedule.down.sql
DROP FUNCTION public.place_order_with_delivery(uuid, uuid, text, text, text, numeric, numeric, numeric, jsonb, text, uuid, text, numeric, uuid, jsonb);
DROP FUNCTION public.place_manual_order_with_delivery(uuid, uuid, text, text, text, text, numeric, jsonb, text, uuid, uuid, text, numeric, jsonb);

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
  p_coupon_id uuid DEFAULT NULL,
  p_address jsonb DEFAULT NULL,
  p_schedule jsonb DEFAULT NULL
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
    p_subtotal, p_discount, p_total, p_items, p_notes, p_delivery_fee, p_coupon_id, p_address);
  v_fee := public.apply_order_delivery(p_order_id, p_city, p_method);
  IF v_fee IS DISTINCT FROM p_delivery_fee THEN
    RAISE EXCEPTION 'The delivery fee is now %', v_fee USING ERRCODE = 'DL004';
  END IF;
  PERFORM public.apply_order_schedule(p_order_id, p_schedule);
  RETURN p_order_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.place_order_with_delivery(uuid, uuid, text, text, text, numeric, numeric, numeric, jsonb, text, uuid, text, numeric, uuid, jsonb, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_order_with_delivery(uuid, uuid, text, text, text, numeric, numeric, numeric, jsonb, text, uuid, text, numeric, uuid, jsonb, jsonb)
  TO service_role, store_api;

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
  p_delivery_fee numeric DEFAULT NULL,
  p_address jsonb DEFAULT NULL,
  p_schedule jsonb DEFAULT NULL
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
    p_delivery_address, p_subtotal, p_items, p_user_id, p_notes, p_delivery_fee, p_address);
  v_fee := public.apply_order_delivery(p_order_id, p_city, p_method);
  IF v_fee IS DISTINCT FROM p_delivery_fee THEN
    RAISE EXCEPTION 'The delivery fee is now %', v_fee USING ERRCODE = 'DL004';
  END IF;
  PERFORM public.apply_order_schedule(p_order_id, p_schedule);
  RETURN p_order_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.place_manual_order_with_delivery(uuid, uuid, text, text, text, text, numeric, jsonb, text, uuid, uuid, text, numeric, jsonb, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_manual_order_with_delivery(uuid, uuid, text, text, text, text, numeric, jsonb, text, uuid, uuid, text, numeric, jsonb, jsonb)
  TO service_role, store_api;
