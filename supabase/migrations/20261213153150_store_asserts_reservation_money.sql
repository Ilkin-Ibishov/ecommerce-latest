-- Stock audit 2026-12-13, AR-18: SECURITY DEFINER stock functions read rows by id with no store check. Writes already
-- fail on the store write guard and the composite foreign keys, but the read came first: a call with another store's
-- id could lock that store's variant and return its stock level in the error text. Each function now starts with
-- assert_row_in_store / assert_rows_in_store (20261207210100), which refuse a row of another store (42501) when
-- the caller is store_api or service_role with a store header, and do nothing for other callers.
-- Bodies, SECURITY DEFINER, search_path and owners are copied from pg_get_functiondef after 20261213152000; only the
-- assert lines at the top of each body are new. Grants stay as they are. No data changes, so it applies the same way
-- to an empty database and to one with rows.
-- This file: record_reservation_payment and update_reservation_price.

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
