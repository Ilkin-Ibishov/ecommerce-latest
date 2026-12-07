-- place_order: the whole checkout write path in one transaction (stock, order, items, status history,
-- coupon redemption). The API validates and prices; this function only writes, and any failure rolls everything
-- back, so the route needs no manual compensation. The coupon row is locked (FOR UPDATE) before the cap checks,
-- and the counter is bumped as used_count + 1, so two concurrent orders cannot both take the last use.
-- Store scope is the same as before: inserts take the store from the column default, the store_api write guard
-- and the composite foreign keys keep every row inside one store.

CREATE OR REPLACE FUNCTION public.place_order(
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
  p_coupon_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $function$
DECLARE
  v_coupon public.coupons%ROWTYPE;
  v_user_uses integer;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'order_has_no_items' USING ERRCODE = 'P0001';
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

  -- Stock first: raises ST001/ST002/ST014, which aborts the whole call.
  PERFORM public.decrement_order_stock(
    p_order_id,
    (SELECT jsonb_agg(jsonb_build_object(
        'variant_id', coalesce(i->>'variant_id', i->>'product_id'),
        'quantity', (i->>'quantity')::integer))
     FROM jsonb_array_elements(p_items) i),
    p_user_id
  );

  INSERT INTO public.orders (
    id, user_id, status, customer_name, customer_phone, delivery_address, notes,
    subtotal_azn, discount_azn, delivery_fee_azn, total_azn, coupon_id
  ) VALUES (
    p_order_id, p_user_id, 'pending', p_customer_name, p_customer_phone, p_delivery_address, p_notes,
    p_subtotal, p_discount, p_delivery_fee, p_total, p_coupon_id
  );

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

REVOKE ALL ON FUNCTION public.place_order(uuid, uuid, text, text, text, numeric, numeric, numeric, jsonb, text, numeric, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_order(uuid, uuid, text, text, text, numeric, numeric, numeric, jsonb, text, numeric, uuid)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.place_order(uuid, uuid, text, text, text, numeric, numeric, numeric, jsonb, text, numeric, uuid)
  TO store_api;
