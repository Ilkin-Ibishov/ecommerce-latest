-- Stock audit 2026-12-13, AR-18: SECURITY DEFINER stock functions read rows by id with no store check. Writes already
-- fail on the store write guard and the composite foreign keys, but the read came first: a call with another store's
-- id could lock that store's variant and return its stock level in the error text. Each function now starts with
-- assert_row_in_store / assert_rows_in_store (20261207210100), which refuse a row of another store (42501) when
-- the caller is store_api or service_role with a store header, and do nothing for other callers.
-- Bodies, SECURITY DEFINER, search_path and owners are copied from pg_get_functiondef after 20261213152000; only the
-- assert lines at the top of each body are new. Grants stay as they are. No data changes, so it applies the same way
-- to an empty database and to one with rows.
-- This file: create_reservation.

CREATE OR REPLACE FUNCTION public.create_reservation(p_variant_id uuid, p_quantity numeric, p_customer_name text, p_customer_phone text, p_agreed_price numeric, p_paid_amount numeric DEFAULT 0, p_hold_type text DEFAULT 'deposit'::text, p_notes text DEFAULT NULL::text, p_expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_actor_id uuid DEFAULT NULL::uuid, p_reservation_number text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_on_hand numeric(12,3);
  v_track_stock boolean;
  v_reserved numeric(12,3);
  v_available numeric(12,3);
  v_res_number text;
  v_res public.reservations%ROWTYPE;
BEGIN
  -- Stock audit AR-18: the variant must belong to the caller's store before it is read or locked.
  PERFORM public.assert_row_in_store('product_variants', p_variant_id);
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
    AND r.status = 'active';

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
