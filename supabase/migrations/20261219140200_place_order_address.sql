-- #500 (docs/design-notes/delivery-v2-phase-2.md §2.1, §3.2): the four placement functions take the address object
-- as a last argument, p_address jsonb DEFAULT NULL, and copy it onto the order through apply_order_address in their
-- transaction. A new argument is a new signature, so each function is dropped and created again from its latest body,
-- changed only by that argument (place_order: 20261218120000_place_order_pending_cap.sql; place_manual_order:
-- 20261214180400_place_manual_order.sql; the two wrappers: 20261215140500_place_order_with_delivery.sql), with the same
-- SECURITY DEFINER, search_path and grants (service_role, store_api). Callers that leave p_address out behave as before.
-- Functions only: no data changes.

DROP FUNCTION public.place_order_with_delivery(uuid, uuid, text, text, text, numeric, numeric, numeric, jsonb, text, uuid, text, numeric, uuid);
DROP FUNCTION public.place_manual_order_with_delivery(uuid, uuid, text, text, text, text, numeric, jsonb, text, uuid, uuid, text, numeric);
DROP FUNCTION public.place_order(uuid, uuid, text, text, text, numeric, numeric, numeric, jsonb, text, numeric, uuid);
DROP FUNCTION public.place_manual_order(uuid, uuid, text, text, text, text, numeric, jsonb, uuid, text, numeric);

CREATE FUNCTION public.place_order(
  p_order_id uuid,
  p_user_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_delivery_address text,
  p_subtotal numeric,
  p_discount numeric,
  p_total numeric,
  p_items jsonb,
  p_notes text DEFAULT NULL,
  p_delivery_fee numeric DEFAULT NULL,
  p_coupon_id uuid DEFAULT NULL,
  p_address jsonb DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $function$
DECLARE
  v_coupon public.coupons%ROWTYPE;
  v_user_uses integer;
  v_store_id uuid;
  v_pending_count integer;
BEGIN
  PERFORM public.assert_row_in_store('coupons', p_coupon_id);
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'order_has_no_items' USING ERRCODE = 'P0001';
  END IF;

  IF p_user_id IS NOT NULL THEN
    PERFORM public.assert_row_in_store('users', p_user_id);
    -- Serialize concurrent order attempts per user without locking public.users rows (avoids FK deadlock with counter_sales).
    PERFORM pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('place_order:' || p_user_id::text, 0)
    );
    SELECT u.store_id INTO v_store_id FROM public.users AS u WHERE u.id = p_user_id;
    SELECT count(*) INTO v_pending_count
    FROM public.orders AS o
    WHERE o.store_id = v_store_id
      AND o.user_id = p_user_id
      AND o.status = 'pending'::public.order_status;
    IF v_pending_count >= 3
       AND NOT EXISTS (SELECT 1 FROM public.orders AS o WHERE o.id = p_order_id) THEN
      RAISE EXCEPTION 'Too many pending orders' USING ERRCODE = 'OR014';
    END IF;
  END IF;

  IF p_coupon_id IS NOT NULL THEN
    SELECT * INTO v_coupon FROM public.coupons WHERE id = p_coupon_id FOR UPDATE;
    IF NOT FOUND OR NOT v_coupon.is_active
       OR (v_coupon.expires_at IS NOT NULL AND v_coupon.expires_at <= now()) THEN
      RAISE EXCEPTION 'coupon_unavailable' USING ERRCODE = 'P0001';
    END IF;
    IF v_coupon.max_uses IS NOT NULL AND v_coupon.max_uses > 0 AND v_coupon.used_count >= v_coupon.max_uses THEN
      RAISE EXCEPTION 'coupon_limit' USING ERRCODE = 'P0001';
    END IF;
    IF v_coupon.max_uses_per_user IS NOT NULL THEN
      SELECT count(*) INTO v_user_uses FROM public.coupon_usages
      WHERE coupon_id = p_coupon_id AND user_id = p_user_id;
      IF v_user_uses >= v_coupon.max_uses_per_user THEN
        RAISE EXCEPTION 'coupon_user_limit' USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  -- S4 lock order: the coupon (above), then the variants of the order by id, before any row of the order is
  -- written. The order_items foreign keys would otherwise take a key-share lock on the variants first, and two
  -- orders for the same variant would deadlock when reserve_order_stock locks them for update.
  -- Stock audit AR-18: the lines' variants and products must belong to the caller's store before they are locked
  -- (as decrement_order_stock checked; a line's variant_id may name a product, so both ids go to both checks).
  PERFORM public.assert_rows_in_store('product_variants', ARRAY(SELECT x.id::uuid
    FROM jsonb_array_elements(p_items) i CROSS JOIN LATERAL (VALUES (i->>'variant_id'), (i->>'product_id')) AS x(id)
    WHERE x.id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'));
  PERFORM public.assert_rows_in_store('products', ARRAY(SELECT x.id::uuid
    FROM jsonb_array_elements(p_items) i CROSS JOIN LATERAL (VALUES (i->>'variant_id'), (i->>'product_id')) AS x(id)
    WHERE x.id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'));
  PERFORM 1 FROM public.product_variants AS pv
  WHERE pv.id IN (
    SELECT COALESCE(
      (SELECT v.id FROM public.product_variants v WHERE v.id = (i->>'variant_id')::uuid),
      (SELECT v.id FROM public.product_variants v
       WHERE v.product_id = (coalesce(i->>'variant_id', i->>'product_id'))::uuid AND v.is_default = true LIMIT 1))
    FROM jsonb_array_elements(p_items) i)
  ORDER BY pv.id
  FOR UPDATE;

  INSERT INTO public.orders (
    id, user_id, status, customer_name, customer_phone, delivery_address, notes,
    subtotal_azn, discount_azn, delivery_fee_azn, total_azn, coupon_id, stock_taken_at_placement
  ) VALUES (
    p_order_id, p_user_id, 'pending', p_customer_name, p_customer_phone, p_delivery_address, p_notes,
    p_subtotal, p_discount, p_delivery_fee, p_total, p_coupon_id, false
  );

  -- #500: entrance, floor and the other address details, in the same transaction.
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

  -- Stock: one order_hold per tracked line; ST002/ST014 abort the whole call, so nothing is saved.
  PERFORM public.reserve_order_stock(p_order_id, p_user_id);

  INSERT INTO public.order_status_history (order_id, old_status, new_status, changed_by)
  VALUES (p_order_id, NULL, 'pending', p_user_id);

  IF p_coupon_id IS NOT NULL THEN
    UPDATE public.coupons SET used_count = used_count + 1 WHERE id = p_coupon_id;
    INSERT INTO public.coupon_usages (coupon_id, user_id, order_id)
    VALUES (p_coupon_id, p_user_id, p_order_id);
  END IF;

  RETURN p_order_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.place_order(uuid, uuid, text, text, text, numeric, numeric, numeric, jsonb, text, numeric, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_order(uuid, uuid, text, text, text, numeric, numeric, numeric, jsonb, text, numeric, uuid, jsonb)
  TO service_role, store_api;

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
  p_address jsonb DEFAULT NULL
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

  -- Same lock order as place_order: the variants by id before any row of the order is written.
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

  -- #500: entrance, floor and the other address details, in the same transaction.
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

  RETURN p_order_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.place_manual_order(uuid, uuid, text, text, text, text, numeric, jsonb, uuid, text, numeric, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_manual_order(uuid, uuid, text, text, text, text, numeric, jsonb, uuid, text, numeric, jsonb)
  TO service_role, store_api;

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
  p_address jsonb DEFAULT NULL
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
  RETURN p_order_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.place_order_with_delivery(uuid, uuid, text, text, text, numeric, numeric, numeric, jsonb, text, uuid, text, numeric, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_order_with_delivery(uuid, uuid, text, text, text, numeric, numeric, numeric, jsonb, text, uuid, text, numeric, uuid, jsonb)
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
  p_address jsonb DEFAULT NULL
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
  RETURN p_order_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.place_manual_order_with_delivery(uuid, uuid, text, text, text, text, numeric, jsonb, text, uuid, uuid, text, numeric, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_manual_order_with_delivery(uuid, uuid, text, text, text, text, numeric, jsonb, text, uuid, uuid, text, numeric, jsonb)
  TO service_role, store_api;
