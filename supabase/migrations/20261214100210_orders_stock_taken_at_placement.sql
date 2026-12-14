-- S4 WP1 (docs/archive/design-notes/s4-stock-flows.md §1): an online order now reserves its stock when it is placed and the
-- stock leaves on hand at courier assignment. Orders placed before S4 already took their stock out at placement
-- (decrement_order_stock) and keep the old cancel and refusal restock, so each order says which kind it is.
-- Existing rows get true (legacy); the default then becomes false, so every order placed from now on reserves.
-- Applies to an empty database (no rows) and to one with rows (all marked legacy).
-- Also the two helpers set_order_status (20261214100500) calls for when stock leaves on hand: assign_order_stock
-- (at courier assignment fulfils the order's holds and writes one online_sale per tracked line, ST070 when on hand is
-- short) and restock_legacy_order (the cancel and refusal restock of a pre-S4 order). Internal: no client role may
-- execute them.
ALTER TABLE public.orders ADD COLUMN stock_taken_at_placement boolean NOT NULL DEFAULT true;
ALTER TABLE public.orders ALTER COLUMN stock_taken_at_placement SET DEFAULT false;

COMMENT ON COLUMN public.orders.stock_taken_at_placement IS
  'True for orders placed before S4: their stock left on hand at placement and a cancel or refusal restocks it. '
  'False: the order reserves at placement and its stock leaves on hand at courier assignment.';

-- Orders placed before S4: the restock of 20261213210410 (once, guarded by "no customer_return yet").
CREATE FUNCTION public.restock_legacy_order(p_order_id uuid, p_store_id uuid, p_actor_id uuid, p_note text)
RETURNS integer
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_restocked_count integer := 0;
  v_rec record;
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.stock_movements AS sm
    WHERE sm.reference_type = 'order' AND sm.reference_id = p_order_id::text
      AND sm.reason = 'customer_return'::public.stock_movement_reason
  ) THEN
    RETURN 0;
  END IF;
  FOR v_rec IN
    SELECT l.variant_id, SUM(l.quantity)::numeric(12,3) AS restock_qty, bool_and(l.track_stock) AS track_stock
    FROM public.order_item_variants(p_order_id) AS l
    WHERE l.variant_id IS NOT NULL
    GROUP BY l.variant_id
    ORDER BY l.variant_id
  LOOP
    PERFORM 1 FROM public.product_variants AS pv WHERE pv.id = v_rec.variant_id FOR UPDATE;
    -- Skip non-tracked variants so trg_apply_stock_movement does not raise ST030.
    IF v_rec.track_stock AND v_rec.restock_qty > 0 THEN
      INSERT INTO public.stock_movements (
        store_id, variant_id, quantity_delta, reason, reference_type, reference_id, actor_id, note
      ) VALUES (
        p_store_id, v_rec.variant_id, v_rec.restock_qty, 'customer_return'::public.stock_movement_reason,
        'order', p_order_id::text, p_actor_id, p_note
      );
      v_restocked_count := v_restocked_count + 1;
    END IF;
  END LOOP;
  RETURN v_restocked_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.restock_legacy_order(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated, store_api, service_role;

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
