-- #959 (docs/design-notes/earn-02.md): a hold pick-up with no seller keeps
-- reservations.created_by while that user is still an allowed seller. If that
-- user is no longer staff or admin, the seller is p_actor_id, the cashier.
-- Latest body: 20270102130300_fulfil_hold_seller.sql. Signature and grants stay.
-- Applies to an empty database and to one with rows: function only.
-- Rollback: supabase/rollbacks/20270102131500_fulfil_hold_removed_creator.down.sql

CREATE OR REPLACE FUNCTION public.fulfil_reservation(
  p_reservation_id uuid,
  p_actor_id uuid,
  p_final_payment numeric DEFAULT 0,
  p_payment_method text DEFAULT 'cash',
  p_seller_id uuid DEFAULT NULL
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
  v_seller uuid;
BEGIN
  PERFORM public.assert_row_in_store('reservations', p_reservation_id);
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

  v_new_paid := v_res.paid_amount + v_final;

  IF v_new_paid <> v_res.agreed_price THEN
    v_shortfall := v_res.agreed_price - v_new_paid;
    RAISE EXCEPTION 'ST015: Shortfall of % AZN: total paid % does not equal agreed price %',
      v_shortfall, v_new_paid, v_res.agreed_price USING ERRCODE = 'ST015';
  END IF;

  IF p_seller_id IS NOT NULL THEN
    v_seller := p_seller_id;
  ELSE
    BEGIN
      PERFORM public.earn_require_seller(v_res.store_id, v_res.created_by);
      v_seller := v_res.created_by;
    EXCEPTION
      WHEN SQLSTATE 'ST183' THEN
        v_seller := p_actor_id;
    END;
  END IF;
  PERFORM public.earn_require_seller(v_res.store_id, v_seller);

  SELECT pv.price, pv.track_stock INTO v_price, v_track
  FROM public.product_variants pv
  WHERE pv.id = v_res.variant_id
  FOR UPDATE;

  INSERT INTO public.counter_sales (
    id, store_id, payload_hash, sold_at, posting_date, payment_method, total_amount, displayed_total,
    total_mismatch, note, cashier_id, posted_by, status, deposit_amount, seller_id
  ) VALUES (
    v_sale_id, v_res.store_id, 'reservation:' || p_reservation_id, v_now, v_now, p_payment_method,
    v_res.agreed_price, v_res.agreed_price, false, v_res.reservation_number, p_actor_id, p_actor_id, 'posted',
    v_res.paid_amount, v_seller
  );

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

  IF v_final > 0 OR v_res.agreed_price = 0 THEN
    INSERT INTO public.counter_sale_payments (store_id, sale_id, method, amount, created_at)
    VALUES (v_res.store_id, v_sale_id, p_payment_method, v_final, v_now);
  END IF;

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

REVOKE ALL ON FUNCTION public.fulfil_reservation(uuid, uuid, numeric, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fulfil_reservation(uuid, uuid, numeric, text, uuid) TO store_api, service_role;
