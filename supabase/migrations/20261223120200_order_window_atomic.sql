-- #614: atomic manual order placement with an optional agreed delivery/pickup window (p_window jsonb DEFAULT NULL).
--   place_manual_order: latest body from 20261219140200_place_order_address.sql.
--   place_manual_order_with_delivery: latest body from 20261223090500_place_order_schedule.sql.
-- Functions only: no existing data changes.
-- Rollback: supabase/rollbacks/20261223120200_order_window_atomic.down.sql
DROP FUNCTION public.place_manual_order_with_delivery(uuid, uuid, text, text, text, text, numeric, jsonb, text, uuid, uuid, text, numeric, jsonb, jsonb);
DROP FUNCTION public.place_manual_order(uuid, uuid, text, text, text, text, numeric, jsonb, uuid, text, numeric, jsonb);

CREATE FUNCTION public.place_manual_order(
  p_order_id uuid,
  p_actor uuid,
  p_source text,
  p_customer_name text,
  p_customer_phone text,
  p_delivery_address text,
  p_subtotal numeric,
  p_items jsonb,
  p_user_id uuid DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_delivery_fee numeric DEFAULT NULL,
  p_address jsonb DEFAULT NULL,
  p_window jsonb DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_sum numeric;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  IF p_source IS NULL OR p_source NOT IN ('phone', 'whatsapp') THEN
    RAISE EXCEPTION 'A manual order comes by phone or whatsapp' USING ERRCODE = '22023';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'order_has_no_items' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public.assert_row_in_store('users', p_actor);
  IF p_user_id IS NOT NULL THEN
    PERFORM public.assert_row_in_store('users', p_user_id);
  END IF;

  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_items) AS i
             WHERE (i->>'quantity')::integer IS NULL OR (i->>'quantity')::integer <= 0
                OR (i->>'line_total')::numeric
                   IS DISTINCT FROM round((i->>'product_price_snapshot')::numeric * (i->>'quantity')::integer, 2)) THEN
    RAISE EXCEPTION 'A line total must be its price times its whole quantity' USING ERRCODE = '22023';
  END IF;
  SELECT sum((i->>'line_total')::numeric) INTO v_sum FROM jsonb_array_elements(p_items) AS i;
  IF v_sum IS DISTINCT FROM p_subtotal THEN
    RAISE EXCEPTION 'Subtotal % does not match the lines (%)', p_subtotal, v_sum USING ERRCODE = '22023';
  END IF;

  PERFORM public.assert_rows_in_store('product_variants', ARRAY(SELECT x.id::uuid
    FROM jsonb_array_elements(p_items) i CROSS JOIN LATERAL (VALUES (i->>'variant_id'), (i->>'product_id')) AS x(id)
    WHERE x.id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'));
  PERFORM public.assert_rows_in_store('products', ARRAY(SELECT x.id::uuid
    FROM jsonb_array_elements(p_items) i CROSS JOIN LATERAL (VALUES (i->>'variant_id'), (i->>'product_id')) AS x(id)
    WHERE x.id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'));
  PERFORM 1 FROM public.product_variants AS pv
  WHERE pv.id IN (
    SELECT COALESCE(
      (SELECT v.id FROM public.product_variants AS v WHERE v.id = (i->>'variant_id')::uuid),
      (SELECT v.id FROM public.product_variants AS v
       WHERE v.product_id = (coalesce(i->>'variant_id', i->>'product_id'))::uuid AND v.is_default = true LIMIT 1))
    FROM jsonb_array_elements(p_items) AS i)
  ORDER BY pv.id
  FOR UPDATE;

  INSERT INTO public.orders (
    id, user_id, status, source, entered_by, customer_name, customer_phone, delivery_address, notes,
    subtotal_azn, discount_azn, delivery_fee_azn, total_azn, coupon_id, stock_taken_at_placement
  ) VALUES (
    p_order_id, p_user_id, 'phone_verified', p_source, p_actor, p_customer_name, p_customer_phone,
    p_delivery_address, p_notes, p_subtotal, 0, p_delivery_fee, p_subtotal + COALESCE(p_delivery_fee, 0), NULL, false
  );

  PERFORM public.apply_order_address(p_order_id, p_address);

  INSERT INTO public.order_items (
    order_id, product_id, variant_id, quantity, product_price_snapshot,
    product_title_snapshot, variant_title_snapshot, sku_snapshot, line_total
  )
  SELECT p_order_id, r.product_id, r.variant_id, r.quantity, r.product_price_snapshot,
         r.product_title_snapshot, r.variant_title_snapshot, r.sku_snapshot, r.line_total
  FROM jsonb_to_recordset(p_items) AS r(
    product_id uuid, variant_id uuid, quantity integer, product_price_snapshot numeric,
    product_title_snapshot text, variant_title_snapshot text, sku_snapshot text, line_total numeric
  );

  PERFORM public.reserve_order_stock(p_order_id, p_actor);

  INSERT INTO public.order_status_history (order_id, old_status, new_status, changed_by)
  VALUES (p_order_id, NULL, 'phone_verified', p_actor);

  IF p_window IS NOT NULL THEN
    PERFORM public.set_order_delivery_window(
      p_order_id, p_actor, (p_window->>'date')::date,
      NULLIF(p_window->>'start', '')::time, NULLIF(p_window->>'end', '')::time
    );
  END IF;

  RETURN p_order_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.place_manual_order(uuid, uuid, text, text, text, text, numeric, jsonb, uuid, text, numeric, jsonb, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_manual_order(uuid, uuid, text, text, text, text, numeric, jsonb, uuid, text, numeric, jsonb, jsonb)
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
  p_schedule jsonb DEFAULT NULL,
  p_window jsonb DEFAULT NULL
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
    p_delivery_address, p_subtotal, p_items, p_user_id, p_notes, p_delivery_fee, p_address, NULL);
  v_fee := public.apply_order_delivery(p_order_id, p_city, p_method);
  IF v_fee IS DISTINCT FROM p_delivery_fee THEN
    RAISE EXCEPTION 'The delivery fee is now %', v_fee USING ERRCODE = 'DL004';
  END IF;
  PERFORM public.apply_order_schedule(p_order_id, p_schedule);
  IF p_window IS NOT NULL THEN
    PERFORM public.set_order_delivery_window(
      p_order_id, p_actor, (p_window->>'date')::date,
      NULLIF(p_window->>'start', '')::time, NULLIF(p_window->>'end', '')::time
    );
  END IF;
  RETURN p_order_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.place_manual_order_with_delivery(uuid, uuid, text, text, text, text, numeric, jsonb, text, uuid, uuid, text, numeric, jsonb, jsonb, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_manual_order_with_delivery(uuid, uuid, text, text, text, text, numeric, jsonb, text, uuid, uuid, text, numeric, jsonb, jsonb, jsonb)
  TO service_role, store_api;
