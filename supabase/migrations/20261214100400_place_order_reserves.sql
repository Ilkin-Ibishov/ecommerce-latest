-- S4 WP1 (docs/design-notes/s4-stock-flows.md §1): place_order reserves instead of taking stock out. Same signature,
-- SECURITY DEFINER, search_path and grants as 20261207280100 (re-stated below). Changes:
--  * decrement_order_stock (dropped in 20261214100300) is no longer called before the order is written;
--  * the order's variants and products are checked against the caller's store and the variants locked by id right
--    after the coupon, before the order and its lines are inserted;
--  * the order is written with stock_taken_at_placement = false;
--  * after its lines, reserve_order_stock writes one order_hold per tracked line, refusing with ST014 when available
--    stock is short whatever allow_negative_stock says.
-- No data changes, so it applies the same way to an empty database and to one with rows.
-- Also assign_order_stock: at courier assignment fulfils the order's holds and writes one online_sale per tracked
-- line (ST070 when on hand is short), called by set_order_status (20261214100500). Internal: no client role may
-- execute it.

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

REVOKE ALL ON FUNCTION public.place_order(uuid, uuid, text, text, text, numeric, numeric, numeric, jsonb, text, numeric, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_order(uuid, uuid, text, text, text, numeric, numeric, numeric, jsonb, text, numeric, uuid)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.place_order(uuid, uuid, text, text, text, numeric, numeric, numeric, jsonb, text, numeric, uuid)
  TO store_api;

CREATE FUNCTION public.assign_order_stock(p_order_id uuid, p_store_id uuid, p_actor_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_short jsonb;
BEGIN
  PERFORM 1 FROM public.reservations AS r
  WHERE r.order_item_id IN (SELECT oi.id FROM public.order_items AS oi WHERE oi.order_id = p_order_id)
    AND r.status = 'active'
  ORDER BY r.id
  FOR UPDATE;
  PERFORM 1 FROM public.product_variants AS pv
  WHERE pv.id IN (SELECT l.variant_id FROM public.order_item_variants(p_order_id) AS l WHERE l.track_stock)
  ORDER BY pv.id
  FOR UPDATE;

  SELECT jsonb_agg(jsonb_build_object(
           'variant_id', n.variant_id, 'sku', COALESCE(pv.sku, n.sku), 'title', n.title,
           'on_hand', trim_scale(pv.on_hand), 'needed', n.need) ORDER BY n.variant_id)
    INTO v_short
  FROM (
    SELECT l.variant_id, sum(l.quantity) AS need, min(oi.sku_snapshot) AS sku, min(oi.product_title_snapshot) AS title
    FROM public.order_item_variants(p_order_id) AS l
    JOIN public.order_items AS oi ON oi.id = l.item_id
    WHERE l.track_stock
    GROUP BY l.variant_id
  ) AS n
  JOIN public.product_variants AS pv ON pv.id = n.variant_id
  WHERE pv.on_hand < n.need;
  IF v_short IS NOT NULL THEN
    RAISE EXCEPTION 'Not enough on hand to hand order % to a courier', p_order_id
      USING ERRCODE = 'ST070', DETAIL = v_short::text;
  END IF;

  UPDATE public.reservations AS r
  SET status = 'fulfilled', fulfilled_by = p_actor_id, fulfilled_at = now(), updated_at = now()
  WHERE r.order_item_id IN (SELECT oi.id FROM public.order_items AS oi WHERE oi.order_id = p_order_id)
    AND r.status = 'active';

  INSERT INTO public.stock_movements (
    store_id, variant_id, quantity_delta, reason, reference_type, reference_id, actor_id
  )
  SELECT p_store_id, l.variant_id, -l.quantity, 'online_sale', 'order', p_order_id::text, p_actor_id
  FROM public.order_item_variants(p_order_id) AS l
  WHERE l.track_stock
  ORDER BY l.variant_id, l.item_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.assign_order_stock(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated, store_api, service_role;
