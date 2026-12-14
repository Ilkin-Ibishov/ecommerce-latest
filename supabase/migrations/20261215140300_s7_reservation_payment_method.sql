-- S7 till close (design note §2, rules §6): a deposit records its method. create_reservation and
-- record_reservation_payment gain p_payment_method (cash, card or card_to_card; default cash, so an old call records
-- cash) and write each deposit to reservation_payments next to paid_amount. The new parameter changes the signature,
-- so each function is dropped and created again: bodies from 20261214100220 (create_reservation) and 20261214140500
-- (record_reservation_payment), SECURITY DEFINER, search_path and grants (service_role, store_api) unchanged. A
-- deposit payment now also refuses an amount with more than two decimals (the ledger keeps qəpik).
-- Functions only: applies the same way to an empty database and to one with rows.

DROP FUNCTION public.create_reservation(uuid, numeric, text, text, numeric, numeric, text, text, timestamptz, uuid, text);
DROP FUNCTION public.record_reservation_payment(uuid, numeric, uuid);

CREATE FUNCTION public.create_reservation(p_variant_id uuid, p_quantity numeric, p_customer_name text, p_customer_phone text, p_agreed_price numeric, p_paid_amount numeric DEFAULT 0, p_hold_type text DEFAULT 'deposit'::text, p_notes text DEFAULT NULL::text, p_expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_actor_id uuid DEFAULT NULL::uuid, p_reservation_number text DEFAULT NULL::text, p_payment_method text DEFAULT 'cash'::text)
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
  -- S4: an order_hold belongs to an order line and is made only when the order is placed.
  IF p_hold_type IS NULL OR p_hold_type NOT IN ('deposit', 'cart_hold') THEN
    RAISE EXCEPTION 'Invalid hold_type: %', p_hold_type USING ERRCODE = 'ST018';
  END IF;
  -- S7: a deposit records how it was paid (rules §6); only cash enters expected cash.
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('cash', 'card', 'card_to_card') THEN
    RAISE EXCEPTION 'Invalid deposit payment method: %', p_payment_method USING ERRCODE = 'ST018';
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

  IF v_res.paid_amount > 0 THEN
    INSERT INTO public.reservation_payments (store_id, reservation_id, amount, method, actor_id)
    VALUES (v_res.store_id, v_res.id, v_res.paid_amount, p_payment_method, p_actor_id);
  END IF;

  RETURN to_jsonb(v_res);
END;
$function$;

CREATE FUNCTION public.record_reservation_payment(p_reservation_id uuid, p_amount numeric, p_actor_id uuid, p_payment_method text DEFAULT 'cash'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_res public.reservations%ROWTYPE;
  v_new_paid numeric(10,2);
BEGIN
  -- Stock audit AR-18: the reservation must belong to the caller's store.
  PERFORM public.assert_row_in_store('reservations', p_reservation_id);
  IF p_actor_id IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST018';
  END IF;
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('cash', 'card', 'card_to_card') THEN
    RAISE EXCEPTION 'Invalid deposit payment method: %', p_payment_method USING ERRCODE = 'ST018';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount, 2) THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero' USING ERRCODE = 'ST018';
  END IF;

  SELECT r.* INTO v_res FROM public.reservations AS r WHERE r.id = p_reservation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reservation not found: %', p_reservation_id USING ERRCODE = 'ST016';
  END IF;
  IF v_res.status <> 'active' THEN
    RAISE EXCEPTION 'Cannot record payment for reservation in % status',
      v_res.status
      USING ERRCODE = 'ST017';
  END IF;
  IF v_res.hold_type = 'order_hold' THEN
    RAISE EXCEPTION 'Reservation % holds an online order; it takes no till payment', p_reservation_id
      USING ERRCODE = 'ST080';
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

  INSERT INTO public.reservation_payments (store_id, reservation_id, amount, method, actor_id)
  VALUES (v_res.store_id, v_res.id, p_amount, p_payment_method, p_actor_id);

  RETURN to_jsonb(v_res);
END;
$function$;

REVOKE ALL ON FUNCTION public.create_reservation(uuid, numeric, text, text, numeric, numeric, text, text, timestamptz, uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_reservation(uuid, numeric, text, text, numeric, numeric, text, text, timestamptz, uuid, text, text)
  TO service_role, store_api;
REVOKE ALL ON FUNCTION public.record_reservation_payment(uuid, numeric, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_reservation_payment(uuid, numeric, uuid, text) TO service_role, store_api;
