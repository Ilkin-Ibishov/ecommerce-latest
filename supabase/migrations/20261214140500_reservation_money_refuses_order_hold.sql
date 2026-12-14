-- S4 audit note (docs/archive/audits/claude-s4-stock-flows-audit-orders-till.md, "Checked and found sound", last line):
-- record_reservation_payment and update_reservation_price did not refuse an online order's hold (order_hold). No
-- screen reaches them with an order hold's id, but the API routes take any reservation id, and a deposit or a price
-- change on an order's hold would put till money and an agreed price on stock the order owns. Both now refuse it
-- with ST080 (order_hold_not_fulfillable, 409), the code fulfil_reservation already uses for an order's hold.
-- Bodies from 20261213153150; only the hold-type check after the status check is new. Signatures, SECURITY DEFINER
-- and grants unchanged. Functions only: applies the same way to an empty database and to one with rows.

CREATE OR REPLACE FUNCTION public.record_reservation_payment(p_reservation_id uuid, p_amount numeric, p_actor_id uuid)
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
  IF p_amount IS NULL OR p_amount <= 0 THEN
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

  RETURN to_jsonb(v_res);
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_reservation_price(p_reservation_id uuid, p_agreed_price numeric, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_res public.reservations%ROWTYPE;
BEGIN
  -- Stock audit AR-18: the reservation must belong to the caller's store.
  PERFORM public.assert_row_in_store('reservations', p_reservation_id);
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
  IF v_res.status <> 'active' THEN
    RAISE EXCEPTION 'Cannot update price for reservation in % status',
      v_res.status
      USING ERRCODE = 'ST017';
  END IF;
  IF v_res.hold_type = 'order_hold' THEN
    RAISE EXCEPTION 'Reservation % holds an online order; its price is the order line''s', p_reservation_id
      USING ERRCODE = 'ST080';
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
