-- S4 WP2 (design note docs/archive/design-notes/s4-stock-flows.md §2, rule §5): a hold pick-up is a till sale at the agreed
-- price. fulfil_reservation now writes one counter sale (total = agreed price, deposit_amount = what was paid before,
-- cashier = the actor, posted), its one line at the agreed price (the line trigger keeps its cost), a payment row for
-- the final amount when it is above 0, and the sale's counter_sale movement (reference 'counter_sale', transaction =
-- the sale), so void and cost treat it like any till sale. The hold is marked fulfilled and linked to the sale.
-- A shortfall is still ST015; an order's hold is not picked up at the till (ST080); a hold quantity that is not
-- whole is refused (ST018, rule §3: whole units in v1). A variant that tracks no stock gets no movement.
-- Lock order (S4): 1. the reservation row; 2. its variant; 3. cost rows only after, through the triggers.
-- Source: 20261213210410_sales_cost_once.sql. The signature gains p_payment_method (the final payment's method,
-- default cash), so the function is dropped and created, and its grants are given again as before.
-- Function only: old pick-ups keep their 'reservation' movement and stay unlinked; an empty database is the same.

DROP FUNCTION public.fulfil_reservation(uuid, uuid, numeric);

CREATE FUNCTION public.fulfil_reservation(
  p_reservation_id uuid,
  p_actor_id uuid,
  p_final_payment numeric DEFAULT 0,
  p_payment_method text DEFAULT 'cash'
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_res public.reservations%ROWTYPE;
  v_new_paid numeric(10,2);
  v_shortfall numeric(10,2);
  v_final numeric(12,2) := COALESCE(p_final_payment, 0);
  v_sale_id uuid := gen_random_uuid();
  v_now timestamptz := now();
  v_price numeric(10,2);
  v_track boolean;
BEGIN
  -- Stock audit AR-18: the reservation must belong to the caller's store.
  PERFORM public.assert_row_in_store('reservations', p_reservation_id);
  -- 1. Lock the reservation row.
  SELECT * INTO v_res
  FROM public.reservations
  WHERE id = p_reservation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reservation not found: %', p_reservation_id USING ERRCODE = 'ST016';
  END IF;

  IF v_res.status <> 'active' THEN
    RAISE EXCEPTION 'Reservation % is already %; only active reservations can be fulfilled',
      p_reservation_id, v_res.status USING ERRCODE = 'ST017';
  END IF;

  IF v_res.hold_type = 'order_hold' THEN
    RAISE EXCEPTION 'Reservation % holds an online order; it leaves with the order, not at the till',
      p_reservation_id USING ERRCODE = 'ST080';
  END IF;

  IF v_res.quantity <> trunc(v_res.quantity) THEN
    RAISE EXCEPTION 'Reservation % holds a quantity that is not whole', p_reservation_id USING ERRCODE = 'ST018';
  END IF;

  -- 2. The final payment must make up the agreed price.
  v_new_paid := v_res.paid_amount + v_final;

  IF v_new_paid <> v_res.agreed_price THEN
    v_shortfall := v_res.agreed_price - v_new_paid;
    RAISE EXCEPTION 'ST015: Shortfall of % AZN: total paid % does not equal agreed price %',
      v_shortfall, v_new_paid, v_res.agreed_price USING ERRCODE = 'ST015';
  END IF;

  -- 3. Lock the variant before any movement.
  SELECT pv.price, pv.track_stock INTO v_price, v_track
  FROM public.product_variants pv
  WHERE pv.id = v_res.variant_id
  FOR UPDATE;

  -- 4. The sale: the deposit paid before counts toward the price and is not a payment of this day.
  INSERT INTO public.counter_sales (
    id, store_id, payload_hash, sold_at, posting_date, payment_method, total_amount, displayed_total,
    total_mismatch, note, cashier_id, posted_by, status, deposit_amount
  ) VALUES (
    v_sale_id, v_res.store_id, 'reservation:' || p_reservation_id, v_now, v_now, p_payment_method,
    v_res.agreed_price, v_res.agreed_price, false, v_res.reservation_number, p_actor_id, p_actor_id, 'posted',
    v_res.paid_amount
  );

  -- 5. The hold is fulfilled and linked to its sale before the movement (C6).
  UPDATE public.reservations
  SET status = 'fulfilled',
      paid_amount = v_new_paid,
      fulfilled_by = p_actor_id,
      fulfilled_at = v_now,
      counter_sale_id = v_sale_id,
      updated_at = v_now
  WHERE id = p_reservation_id
  RETURNING * INTO v_res;

  INSERT INTO public.counter_sale_lines (
    store_id, sale_id, line_no, variant_id, quantity, list_unit_price, charged_unit_price, bundle_id,
    net_line_total, price_mismatch, reservation_override
  ) VALUES (
    v_res.store_id, v_sale_id, 1, v_res.variant_id, v_res.quantity::integer, v_price,
    round(v_res.agreed_price / v_res.quantity, 2), NULL, v_res.agreed_price,
    round(v_res.agreed_price / v_res.quantity, 2) <> v_price, false
  );

  IF v_final > 0 THEN
    INSERT INTO public.counter_sale_payments (store_id, sale_id, method, amount, created_at)
    VALUES (v_res.store_id, v_sale_id, p_payment_method, v_final, v_now);
  END IF;

  -- 6. The sale's own movement, as post_counter_sale writes it.
  IF v_track THEN
    INSERT INTO public.stock_movements (
      store_id, variant_id, quantity_delta, reason, reference_type, reference_id, transaction_id, posting_date,
      actor_id
    ) VALUES (
      v_res.store_id, v_res.variant_id, -v_res.quantity, 'counter_sale', 'counter_sale', v_sale_id::text, v_sale_id,
      v_now, p_actor_id
    );
  END IF;

  RETURN to_jsonb(v_res);
END;
$function$;

REVOKE ALL ON FUNCTION public.fulfil_reservation(uuid, uuid, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fulfil_reservation(uuid, uuid, numeric, text) TO store_api, service_role;
