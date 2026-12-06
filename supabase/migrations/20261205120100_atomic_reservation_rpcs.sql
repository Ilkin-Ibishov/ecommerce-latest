-- Atomic locking RPCs for reservation creation, installment payment, and price updates (ORD-005, API-005).
-- Error codes: ST002 variant missing | ST014 insufficient available stock | ST016 reservation missing
--              ST017 reservation not active | ST018 invalid input | ST019 balance/price conflict | ST030 non-tracked

CREATE OR REPLACE FUNCTION public.create_reservation (
  p_variant_id uuid, p_quantity numeric, p_customer_name text, p_customer_phone text,
  p_agreed_price numeric, p_paid_amount numeric DEFAULT 0, p_hold_type text DEFAULT 'deposit',
  p_notes text DEFAULT NULL, p_expires_at timestamp with time zone DEFAULT NULL,
  p_actor_id uuid DEFAULT NULL, p_reservation_number text DEFAULT NULL
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
  AS $function$
DECLARE
  v_on_hand numeric(12,3);
  v_track_stock boolean;
  v_reserved numeric(12,3);
  v_available numeric(12,3);
  v_res_number text;
  v_res public.reservations%ROWTYPE;
BEGIN
  IF p_actor_id IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST018';
  END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Reservation quantity must be greater than zero' USING ERRCODE = 'ST018';
  END IF;
  IF p_agreed_price IS NULL OR p_agreed_price < 0 THEN
    RAISE EXCEPTION 'Agreed price must be non-negative' USING ERRCODE = 'ST018';
  END IF;
  IF p_paid_amount IS NULL OR p_paid_amount < 0 OR p_paid_amount > p_agreed_price THEN
    RAISE EXCEPTION 'Paid amount cannot be negative or exceed agreed price' USING ERRCODE = 'ST018';
  END IF;
  IF p_hold_type IS NULL OR p_hold_type NOT IN ('deposit', 'order_hold', 'cart_hold') THEN
    RAISE EXCEPTION 'Invalid hold_type: %', p_hold_type USING ERRCODE = 'ST018';
  END IF;
  IF p_customer_name IS NULL OR char_length(trim(p_customer_name)) = 0 THEN
    RAISE EXCEPTION 'Customer name is required' USING ERRCODE = 'ST018';
  END IF;
  IF p_customer_phone IS NULL OR char_length(trim(p_customer_phone)) = 0 THEN
    RAISE EXCEPTION 'Customer phone is required' USING ERRCODE = 'ST018';
  END IF;

  -- Lock the variant row to serialize concurrent holds against the same unit.
  SELECT pv.on_hand, pv.track_stock INTO v_on_hand, v_track_stock
  FROM public.product_variants AS pv
  WHERE pv.id = p_variant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Variant not found: %', p_variant_id USING ERRCODE = 'ST002';
  END IF;
  IF NOT v_track_stock THEN
    RAISE EXCEPTION 'Cannot create reservation for non-tracked variant %', p_variant_id USING ERRCODE = 'ST030';
  END IF;

  SELECT COALESCE(SUM(r.quantity), 0) INTO v_reserved
  FROM public.reservations AS r
  WHERE r.variant_id = p_variant_id
    AND r.status = 'active'
    AND (r.expires_at IS NULL OR r.expires_at > now());

  v_available := v_on_hand - v_reserved;
  IF v_available < p_quantity THEN
    RAISE EXCEPTION 'ST014: Insufficient available stock for variant % (available: %, requested: %)',
      p_variant_id, GREATEST(0, v_available), p_quantity USING ERRCODE = 'ST014';
  END IF;

  v_res_number := COALESCE(
    NULLIF(trim(p_reservation_number), ''),
    'RES-' || upper(substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 8))
  );

  INSERT INTO public.reservations (
    reservation_number, variant_id, quantity, customer_name, customer_phone,
    hold_type, status, agreed_price, paid_amount, notes, expires_at, created_by
  ) VALUES (
    v_res_number, p_variant_id, p_quantity, trim(p_customer_name), trim(p_customer_phone),
    p_hold_type, 'active', p_agreed_price, p_paid_amount, p_notes, p_expires_at, p_actor_id
  )
  RETURNING * INTO v_res;

  RETURN to_jsonb(v_res);
END;
$function$;

REVOKE ALL ON FUNCTION public.create_reservation(uuid, numeric, text, text, numeric, numeric, text, text, timestamp with time zone, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_reservation(uuid, numeric, text, text, numeric, numeric, text, text, timestamp with time zone, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.record_reservation_payment (
  p_reservation_id uuid, p_amount numeric, p_actor_id uuid
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
  AS $function$
DECLARE
  v_res public.reservations%ROWTYPE;
  v_new_paid numeric(10,2);
BEGIN
  IF p_actor_id IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST018';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero' USING ERRCODE = 'ST018';
  END IF;

  SELECT r.* INTO v_res FROM public.reservations AS r WHERE r.id = p_reservation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reservation not found: %', p_reservation_id USING ERRCODE = 'ST016';
  END IF;
  IF v_res.status <> 'active' OR (v_res.expires_at IS NOT NULL AND v_res.expires_at <= now()) THEN
    RAISE EXCEPTION 'Cannot record payment for reservation in % status',
      CASE WHEN v_res.status = 'active' THEN 'expired' ELSE v_res.status END
      USING ERRCODE = 'ST017';
  END IF;

  v_new_paid := v_res.paid_amount + p_amount;
  IF v_new_paid > v_res.agreed_price THEN
    RAISE EXCEPTION 'Payment amount of % AZN exceeds remaining balance of % AZN',
      p_amount, (v_res.agreed_price - v_res.paid_amount) USING ERRCODE = 'ST019';
  END IF;

  UPDATE public.reservations AS r
  SET paid_amount = v_new_paid, updated_at = now()
  WHERE r.id = p_reservation_id
  RETURNING * INTO v_res;

  RETURN to_jsonb(v_res);
END;
$function$;

REVOKE ALL ON FUNCTION public.record_reservation_payment(uuid, numeric, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_reservation_payment(uuid, numeric, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.update_reservation_price (
  p_reservation_id uuid, p_agreed_price numeric, p_actor_id uuid
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
  AS $function$
DECLARE
  v_res public.reservations%ROWTYPE;
BEGIN
  IF p_actor_id IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST018';
  END IF;
  IF p_agreed_price IS NULL OR p_agreed_price < 0 THEN
    RAISE EXCEPTION 'Agreed price must be non-negative' USING ERRCODE = 'ST018';
  END IF;

  SELECT r.* INTO v_res FROM public.reservations AS r WHERE r.id = p_reservation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reservation not found: %', p_reservation_id USING ERRCODE = 'ST016';
  END IF;
  IF v_res.status <> 'active' OR (v_res.expires_at IS NOT NULL AND v_res.expires_at <= now()) THEN
    RAISE EXCEPTION 'Cannot update price for reservation in % status',
      CASE WHEN v_res.status = 'active' THEN 'expired' ELSE v_res.status END
      USING ERRCODE = 'ST017';
  END IF;
  IF p_agreed_price < v_res.paid_amount THEN
    RAISE EXCEPTION 'New agreed price (%) cannot be lower than amount already paid (%)',
      p_agreed_price, v_res.paid_amount USING ERRCODE = 'ST019';
  END IF;

  UPDATE public.reservations AS r
  SET agreed_price = p_agreed_price, updated_at = now()
  WHERE r.id = p_reservation_id
  RETURNING * INTO v_res;

  RETURN to_jsonb(v_res);
END;
$function$;

REVOKE ALL ON FUNCTION public.update_reservation_price(uuid, numeric, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_reservation_price(uuid, numeric, uuid) TO service_role;
