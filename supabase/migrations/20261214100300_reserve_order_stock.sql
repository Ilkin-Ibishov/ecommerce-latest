-- S4 WP1 (docs/archive/design-notes/s4-stock-flows.md §1, rules §3): an online order reserves its stock when it is placed;
-- placing it always needs available stock, whatever allow_negative_stock says (that setting covers movements only).
-- 1. order_item_variants(order): each order line with its variant, resolved as set_order_status always did
--    (the line's variant, else the product's default variant), and whether the variant tracks stock.
-- 2. reserve_order_stock(order, actor): locks the order's tracked variants by id, refuses with ST014 when available
--    (on hand minus active reservations) is short for any of them, and writes one order_hold per tracked line.
--    Called by place_order only; no client role may execute either function.
-- 3. decrement_order_stock goes: no order takes stock out at placement any more.
-- 4. trg_apply_stock_movement loses its online_sale check against all active reservations: at courier assignment
--    it refused an order whenever other orders' holds exceeded what was left (on hand 4, holds 2 and 3: both
--    refused for ever). Assignment checks on hand against the order's own need (set_order_status, ST070).
--    Body, search_path and owner of the trigger from 20261213151000; only that block and its variable go.
-- No data changes, so it applies the same way to an empty database and to one with rows.

CREATE FUNCTION public.order_item_variants(p_order_id uuid)
RETURNS TABLE(item_id uuid, variant_id uuid, quantity integer, line_total numeric, track_stock boolean)
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT oi.id, rv.vid, oi.quantity, oi.line_total, COALESCE(pv.track_stock, false)
  FROM public.order_items AS oi
  CROSS JOIN LATERAL (
    SELECT COALESCE(oi.variant_id, (
      SELECT pv0.id FROM public.product_variants AS pv0
      WHERE pv0.product_id = oi.product_id AND pv0.is_default = true
      LIMIT 1)) AS vid
  ) AS rv
  LEFT JOIN public.product_variants AS pv ON pv.id = rv.vid
  WHERE oi.order_id = p_order_id
$function$;

REVOKE ALL ON FUNCTION public.order_item_variants(uuid) FROM PUBLIC, anon, authenticated, store_api, service_role;

-- Lock order (design note): the caller holds the order; this takes the variants by id, then writes the holds.
CREATE FUNCTION public.reserve_order_stock(p_order_id uuid, p_actor_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_store_id uuid;
  v_name text;
  v_phone text;
  v_short record;
BEGIN
  SELECT o.store_id, o.customer_name, o.customer_phone INTO v_store_id, v_name, v_phone
  FROM public.orders AS o WHERE o.id = p_order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id USING ERRCODE = 'ST050';
  END IF;
  IF EXISTS (SELECT 1 FROM public.order_item_variants(p_order_id) AS l WHERE l.variant_id IS NULL) THEN
    RAISE EXCEPTION 'Variant not found' USING ERRCODE = 'ST002';
  END IF;
  PERFORM public.assert_rows_in_store('product_variants',
    ARRAY(SELECT l.variant_id FROM public.order_item_variants(p_order_id) AS l));

  PERFORM 1 FROM public.product_variants AS pv
  WHERE pv.id IN (SELECT l.variant_id FROM public.order_item_variants(p_order_id) AS l WHERE l.track_stock)
  ORDER BY pv.id
  FOR UPDATE;

  SELECT n.variant_id, n.need, pv.on_hand - COALESCE(res.qty, 0) AS available INTO v_short
  FROM (
    SELECT l.variant_id, sum(l.quantity) AS need
    FROM public.order_item_variants(p_order_id) AS l
    WHERE l.track_stock
    GROUP BY l.variant_id
  ) AS n
  JOIN public.product_variants AS pv ON pv.id = n.variant_id
  LEFT JOIN LATERAL (
    SELECT sum(r.quantity) AS qty FROM public.reservations AS r
    WHERE r.variant_id = n.variant_id AND r.status = 'active'
  ) AS res ON true
  WHERE pv.on_hand - COALESCE(res.qty, 0) < n.need
  ORDER BY n.variant_id
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Insufficient available stock for variant % (available: %, requested: %)',
      v_short.variant_id, GREATEST(0, v_short.available), v_short.need USING ERRCODE = 'ST014';
  END IF;

  INSERT INTO public.reservations (
    store_id, reservation_number, variant_id, quantity, customer_name, customer_phone,
    hold_type, status, agreed_price, paid_amount, created_by, order_item_id
  )
  SELECT v_store_id, 'RES-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
         l.variant_id, l.quantity, trim(v_name), trim(v_phone),
         'order_hold', 'active', l.line_total, 0, p_actor_id, l.item_id
  FROM public.order_item_variants(p_order_id) AS l
  WHERE l.track_stock
  ORDER BY l.variant_id, l.item_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.reserve_order_stock(uuid, uuid) FROM PUBLIC, anon, authenticated, store_api, service_role;

DROP FUNCTION public.decrement_order_stock(uuid, jsonb, uuid);

CREATE OR REPLACE FUNCTION public.trg_apply_stock_movement()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_new_stock numeric(12,3);
  v_allow_negative boolean := false;
  v_track_stock boolean;
BEGIN
  SELECT track_stock INTO v_track_stock
  FROM public.product_variants
  WHERE id = NEW.variant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Variant not found: %', NEW.variant_id USING ERRCODE = 'ST002';
  END IF;
  IF NOT v_track_stock THEN
    RAISE EXCEPTION 'Stock movements cannot be created for non-tracked variant %', NEW.variant_id
      USING ERRCODE = 'ST030';
  END IF;
  v_allow_negative := COALESCE((SELECT ss.allow_negative_stock FROM public.site_settings ss WHERE ss.store_id = NEW.store_id), false);
  IF v_allow_negative THEN
    UPDATE public.product_variants
    SET on_hand = on_hand + NEW.quantity_delta,
        updated_at = now()
    WHERE id = NEW.variant_id
    RETURNING on_hand INTO v_new_stock;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Variant not found: %', NEW.variant_id USING ERRCODE = 'ST002';
    END IF;
    IF v_new_stock < 0 THEN
      NEW.negative_stock_override := true;
    END IF;
  ELSE
    UPDATE public.product_variants
    SET on_hand = on_hand + NEW.quantity_delta,
        updated_at = now()
    WHERE id = NEW.variant_id AND (on_hand + NEW.quantity_delta) >= 0
    RETURNING on_hand INTO v_new_stock;
    IF NOT FOUND THEN
      IF NOT EXISTS (SELECT 1 FROM public.product_variants WHERE id = NEW.variant_id) THEN
        RAISE EXCEPTION 'Variant not found: %', NEW.variant_id USING ERRCODE = 'ST002';
      ELSE
        RAISE EXCEPTION 'Insufficient stock for variant %', NEW.variant_id USING ERRCODE = 'ST001';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
