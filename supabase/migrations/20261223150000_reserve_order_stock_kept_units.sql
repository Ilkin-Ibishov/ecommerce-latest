-- #488: an order edit no longer refuses units the order already held. edit_order released the order's holds and
-- took them again through reserve_order_stock, which asked for available stock (on hand minus every other active hold)
-- for the whole order. Once a write-off, stocktake or till override took on hand below the holds, even the oldest,
-- fully covered order was refused (ST014) for any edit: on hand 4, older order holds 3, newer order holds 3, and an
-- edit of another line of the older order saw 4 - 3 = 1 free for its 3 units.
-- 1. reserve_order_stock gets p_held (variant id -> units the order held before the edit, default none): a variant is
--    short only when its need is above both available and what the order held. Placement passes nothing, so placing
--    an order still always needs available stock (rules 03-stock §2). Body from 20261214100300; only the short check
--    and the signature change. It stays callable by no client role.
-- 2. edit_order passes what it held: 20261223150100.
-- No data changes, so it applies the same way to an empty database and to one with rows.

DROP FUNCTION public.reserve_order_stock(uuid, uuid);

CREATE FUNCTION public.reserve_order_stock(p_order_id uuid, p_actor_id uuid, p_held jsonb DEFAULT '{}'::jsonb)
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
  WHERE n.need > GREATEST(pv.on_hand - COALESCE(res.qty, 0),
                          COALESCE((COALESCE(p_held, '{}'::jsonb)->>n.variant_id::text)::numeric, 0))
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

REVOKE ALL ON FUNCTION public.reserve_order_stock(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated, store_api, service_role;
