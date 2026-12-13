-- S3: sale writers no longer rebuild cost history; the movement cost trigger costs each movement once.
-- Function bodies are re-created whole (over 200 lines), with only the cost-replay calls removed.

CREATE OR REPLACE FUNCTION public.decrement_order_stock(p_order_id uuid, p_lines jsonb, p_actor_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_line jsonb;
  v_variant_id uuid;
  v_qty numeric;
  v_reserved numeric;
  v_available numeric;
  v_allow_negative boolean := false;
  v_track_stock boolean;
  v_rec record;
  v_store_id uuid;
BEGIN
  -- Stock audit AR-18: every id must belong to the caller's store before any row is read or locked.
  PERFORM public.assert_rows_in_store('product_variants', ARRAY(SELECT (e->>'variant_id')::uuid FROM jsonb_array_elements(COALESCE(p_lines, '[]'::jsonb)) e WHERE (e->>'variant_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'));
  PERFORM public.assert_rows_in_store('products', ARRAY(SELECT (e->>'variant_id')::uuid FROM jsonb_array_elements(COALESCE(p_lines, '[]'::jsonb)) e WHERE (e->>'variant_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'));
  PERFORM public.assert_row_in_store('orders', p_order_id);
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_lines) elem
    WHERE COALESCE(
      (SELECT pv.id FROM public.product_variants pv WHERE pv.id = (elem->>'variant_id')::uuid),
      (SELECT pv.id FROM public.product_variants pv WHERE pv.product_id = (elem->>'variant_id')::uuid AND pv.is_default = true LIMIT 1)
    ) IS NULL
  ) THEN
    RAISE EXCEPTION 'Variant not found' USING ERRCODE = 'ST002';
  END IF;
  SELECT o.store_id INTO v_store_id FROM public.orders o WHERE o.id = p_order_id;
  v_store_id := COALESCE(v_store_id, public.default_store_id());
  v_allow_negative := COALESCE(
    (SELECT ss.allow_negative_stock FROM public.site_settings ss WHERE ss.store_id = v_store_id), false);
  FOR v_rec IN
    WITH aggregated AS (
      SELECT
        COALESCE(
          (SELECT pv.id FROM public.product_variants pv WHERE pv.id = (elem->>'variant_id')::uuid),
          (SELECT pv.id FROM public.product_variants pv WHERE pv.product_id = (elem->>'variant_id')::uuid AND pv.is_default = true LIMIT 1)
        ) AS variant_id,
        SUM((elem->>'quantity')::numeric) AS req_qty
      FROM jsonb_array_elements(p_lines) elem
      GROUP BY 1
    )
    SELECT agg.variant_id, agg.req_qty, pv.on_hand, pv.track_stock
    FROM aggregated agg
    JOIN public.product_variants pv ON pv.id = agg.variant_id
    ORDER BY pv.id ASC
    FOR UPDATE OF pv
  LOOP
    IF v_rec.track_stock THEN
      SELECT COALESCE(SUM(quantity), 0) INTO v_reserved
      FROM public.reservations
      WHERE variant_id = v_rec.variant_id
        AND status = 'active';
      v_available := v_rec.on_hand - v_reserved;
      IF NOT v_allow_negative AND v_available < v_rec.req_qty THEN
        RAISE EXCEPTION 'Insufficient available stock for variant % (available: %, requested: %)',
          v_rec.variant_id, GREATEST(0, v_available), v_rec.req_qty USING ERRCODE = 'ST014';
      END IF;
    END IF;
  END LOOP;
  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_variant_id := COALESCE(
      (SELECT pv.id FROM public.product_variants pv WHERE pv.id = (v_line->>'variant_id')::uuid),
      (SELECT pv.id FROM public.product_variants pv WHERE pv.product_id = (v_line->>'variant_id')::uuid AND pv.is_default = true LIMIT 1)
    );
    v_qty := (v_line->>'quantity')::numeric;
    SELECT track_stock INTO v_track_stock FROM public.product_variants WHERE id = v_variant_id;
    IF v_track_stock THEN
      INSERT INTO public.stock_movements (
        variant_id, quantity_delta, reason, reference_type, reference_id, actor_id, store_id
      ) VALUES (
        v_variant_id, -v_qty, 'online_sale', 'order', p_order_id::text, p_actor_id,
        v_store_id
      );
    END IF;
  END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fulfil_reservation(p_reservation_id uuid, p_actor_id uuid, p_final_payment numeric DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_res public.reservations%ROWTYPE;
  v_new_paid numeric(10,2);
  v_shortfall numeric(10,2);
BEGIN
  -- Stock audit AR-18: the reservation must belong to the caller's store.
  PERFORM public.assert_row_in_store('reservations', p_reservation_id);
  -- 1. Lock reservation row FOR UPDATE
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

  -- 2. Apply final payment and verify full payment
  v_new_paid := v_res.paid_amount + COALESCE(p_final_payment, 0);

  IF v_new_paid <> v_res.agreed_price THEN
    v_shortfall := v_res.agreed_price - v_new_paid;
    RAISE EXCEPTION 'ST015: Shortfall of % AZN: total paid % does not equal agreed price %',
      v_shortfall, v_new_paid, v_res.agreed_price USING ERRCODE = 'ST015';
  END IF;

  -- 3. Set reservation to fulfilled BEFORE inserting movement (C6 invariant)
  UPDATE public.reservations
  SET status = 'fulfilled',
      paid_amount = v_new_paid,
      fulfilled_by = p_actor_id,
      fulfilled_at = now(),
      updated_at = now()
  WHERE id = p_reservation_id
  RETURNING * INTO v_res;

  -- 4. Insert physical inventory exit (counter_sale)
  INSERT INTO public.stock_movements (
    variant_id,
    quantity_delta,
    reason,
    reference_type,
    reference_id,
    actor_id
  ) VALUES (
    v_res.variant_id,
    -v_res.quantity,
    'counter_sale',
    'reservation',
    p_reservation_id::text,
    p_actor_id
  );


  RETURN to_jsonb(v_res);
END;
$function$;

CREATE OR REPLACE FUNCTION public.post_counter_sale(p_sale jsonb, p_payload_hash text, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_id uuid := (p_sale->>'id')::uuid;
  v_existing_hash text;
  v_posting timestamptz := now();
  v_total numeric(12,2) := (p_sale->>'total_amount')::numeric;
  v_inserted integer;
  v_wanted integer;
  v_locked integer;
BEGIN
  -- Stock audit AR-18: the sale id and every line's variant must belong to the caller's store before any read.
  PERFORM public.assert_row_in_store('counter_sales', v_id);
  PERFORM public.assert_rows_in_store('product_variants', ARRAY(SELECT (e->>'variant_id')::uuid FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_sale->'lines') = 'array' THEN p_sale->'lines' ELSE '[]'::jsonb END) e WHERE (e->>'variant_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'));
  SELECT payload_hash INTO v_existing_hash FROM public.counter_sales WHERE id = v_id;
  IF FOUND THEN
    IF v_existing_hash <> p_payload_hash THEN
      RAISE EXCEPTION 'Counter sale % already exists with a different payload', v_id USING ERRCODE = 'ST020';
    END IF;
    RETURN public.counter_sale_json(v_id) || jsonb_build_object('replayed', true);
  END IF;
  IF jsonb_array_length(COALESCE(p_sale->'lines', '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'A counter sale needs at least one line' USING ERRCODE = 'ST024';
  END IF;
  SELECT count(DISTINCT (l->>'variant_id')::uuid) INTO v_wanted
  FROM jsonb_array_elements(p_sale->'lines') l;
  WITH locked AS (
    SELECT pv.id FROM public.product_variants pv
    WHERE pv.id IN (SELECT (l->>'variant_id')::uuid FROM jsonb_array_elements(p_sale->'lines') l)
    ORDER BY pv.id
    FOR UPDATE
  )
  SELECT count(*) INTO v_locked FROM locked;
  IF v_locked <> v_wanted THEN
    RAISE EXCEPTION 'Variant not found' USING ERRCODE = 'ST002';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_sale->'lines') l WHERE (l->>'net_line_total')::numeric < 0)
     OR (SELECT sum((l->>'net_line_total')::numeric) FROM jsonb_array_elements(p_sale->'lines') l) <> v_total THEN
    RAISE EXCEPTION 'Line totals do not sum to the sale total %', v_total USING ERRCODE = 'ST023';
  END IF;
  INSERT INTO public.counter_sales (
    id, payload_hash, sold_at, posting_date, payment_method, bundle_discount, owner_discount,
    total_amount, displayed_total, total_mismatch, note, cashier_id, posted_by, status
  ) VALUES (
    v_id, p_payload_hash, (p_sale->>'sold_at')::timestamptz, v_posting, p_sale->>'payment_method',
    COALESCE((p_sale->>'bundle_discount')::numeric, 0), COALESCE((p_sale->>'owner_discount')::numeric, 0),
    v_total, (p_sale->>'displayed_total')::numeric, (p_sale->>'displayed_total')::numeric <> v_total,
    NULLIF(trim(p_sale->>'note'), ''), p_session_user, p_session_user, 'posted'
  )
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN
    SELECT payload_hash INTO v_existing_hash FROM public.counter_sales WHERE id = v_id;
    IF v_existing_hash <> p_payload_hash THEN
      RAISE EXCEPTION 'Counter sale % already exists with a different payload', v_id USING ERRCODE = 'ST020';
    END IF;
    RETURN public.counter_sale_json(v_id) || jsonb_build_object('replayed', true);
  END IF;
  INSERT INTO public.counter_sale_payments (sale_id, method, amount, created_at)
  VALUES (v_id, p_sale->>'payment_method', v_total, v_posting);
  INSERT INTO public.counter_sale_lines (
    sale_id, line_no, variant_id, quantity, list_unit_price, charged_unit_price, bundle_id,
    net_line_total, price_mismatch, reservation_override
  )
  SELECT
    v_id, l.line_no, l.variant_id, l.quantity, pv.price, l.charged_unit_price, l.bundle_id,
    l.net_line_total,
    l.charged_unit_price <> pv.price,
    COALESCE(r.reserved, 0) > 0 AND pv.on_hand - COALESCE(r.reserved, 0) - s.sale_qty < 0
  FROM jsonb_to_recordset(p_sale->'lines') AS l(
    line_no integer, variant_id uuid, quantity integer, charged_unit_price numeric,
    bundle_id uuid, net_line_total numeric)
  JOIN public.product_variants pv ON pv.id = l.variant_id
  JOIN (
    SELECT (x->>'variant_id')::uuid AS variant_id, sum((x->>'quantity')::integer) AS sale_qty
    FROM jsonb_array_elements(p_sale->'lines') x GROUP BY 1
  ) s ON s.variant_id = l.variant_id
  LEFT JOIN (
    SELECT variant_id, sum(quantity) AS reserved FROM public.reservations
    WHERE status = 'active'
    GROUP BY variant_id
  ) r ON r.variant_id = l.variant_id;
  BEGIN
    INSERT INTO public.stock_movements (
      variant_id, quantity_delta, reason, reference_type, reference_id, transaction_id, posting_date, actor_id
    )
    SELECT csl.variant_id, -csl.quantity, 'counter_sale', 'counter_sale', v_id::text, v_id, v_posting, p_session_user
    FROM public.counter_sale_lines csl
    JOIN public.product_variants pv ON pv.id = csl.variant_id
    WHERE csl.sale_id = v_id AND pv.track_stock = true
    ORDER BY csl.line_no;
  EXCEPTION WHEN SQLSTATE 'ST001' THEN
    UPDATE public.counter_sales SET status = 'needs_owner', needs_owner_reason = 'on_hand' WHERE id = v_id;
  END;
  RETURN public.counter_sale_json(v_id) || jsonb_build_object('replayed', false);
END;
$function$;

CREATE OR REPLACE FUNCTION public.post_pending_counter_sale(p_id uuid, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_status text;
  v_posting timestamptz;
  v_reason text;
BEGIN
  -- Stock audit AR-18: the sale must belong to the caller's store.
  PERFORM public.assert_row_in_store('counter_sales', p_id);
  SELECT status, posting_date, needs_owner_reason INTO v_status, v_posting, v_reason
  FROM public.counter_sales WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Counter sale not found: %', p_id USING ERRCODE = 'ST016';
  END IF;
  IF v_status <> 'needs_owner' THEN
    RAISE EXCEPTION 'Counter sale % is %; only needs_owner sales can be posted', p_id, v_status
      USING ERRCODE = 'ST025';
  END IF;
  PERFORM 1 FROM public.product_variants pv
  WHERE pv.id IN (SELECT variant_id FROM public.counter_sale_lines WHERE sale_id = p_id)
  ORDER BY pv.id
  FOR UPDATE;
  -- #316 (Ilkin 2026-12-13): a sale parked because stock was short takes its cost now, at approval,
  -- so goods received in between are what it costs. The engine then books the movement at that cost.
  IF v_reason = 'on_hand' THEN
    PERFORM set_config('inventory.reprice_parked_sale', p_id::text, true);
    UPDATE public.counter_sale_line_costs c
    SET unit_cost = COALESCE(vc.avg_cost, vc.cost_price)
    FROM public.counter_sale_lines l
    JOIN public.variant_costs vc ON vc.variant_id = l.variant_id
    WHERE c.sale_id = p_id AND l.sale_id = c.sale_id AND l.line_no = c.line_no;
    PERFORM set_config('inventory.reprice_parked_sale', '', true);
  END IF;
  INSERT INTO public.stock_movements (
    variant_id, quantity_delta, reason, reference_type, reference_id, transaction_id, posting_date, actor_id
  )
  SELECT csl.variant_id, -csl.quantity, 'counter_sale', 'counter_sale', p_id::text, p_id, v_posting, p_session_user
  FROM public.counter_sale_lines csl
  JOIN public.product_variants pv ON pv.id = csl.variant_id
  WHERE csl.sale_id = p_id AND pv.track_stock = true
  ORDER BY csl.line_no;
  UPDATE public.counter_sale_lines l
  SET posted_after_count = EXISTS (
    SELECT 1 FROM public.stocktake_line_snapshots s
    JOIN public.stocktake_lines sl ON sl.id = s.line_id
    JOIN public.stocktakes st ON st.id = sl.stocktake_id AND st.status <> 'cancelled'
    WHERE sl.variant_id = l.variant_id AND s.captured_at > v_posting)
  WHERE l.sale_id = p_id;
  UPDATE public.counter_sales
  SET status = 'posted', resolved_by = p_session_user, resolved_at = now()
  WHERE id = p_id;
  RETURN public.counter_sale_json(p_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.void_counter_sale(p_id uuid, p_reason text, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_status text;
  v_posting timestamptz;
BEGIN
  -- Stock audit AR-18: the sale must belong to the caller's store.
  PERFORM public.assert_row_in_store('counter_sales', p_id);
  IF p_reason IS NULL OR char_length(trim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'A void needs a reason' USING ERRCODE = 'ST026';
  END IF;
  SELECT status, posting_date INTO v_status, v_posting
  FROM public.counter_sales WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Counter sale not found: %', p_id USING ERRCODE = 'ST016';
  END IF;
  IF v_status = 'voided' THEN
    RAISE EXCEPTION 'Counter sale % is already voided', p_id USING ERRCODE = 'ST022';
  END IF;
  IF v_status = 'posted' THEN
    PERFORM 1 FROM public.product_variants pv
    WHERE pv.id IN (SELECT variant_id FROM public.counter_sale_lines WHERE sale_id = p_id)
    ORDER BY pv.id
    FOR UPDATE;
    INSERT INTO public.stock_movements (
      variant_id, quantity_delta, reason, reference_type, reference_id, transaction_id,
      correlation_id, posting_date, actor_id, note
    )
    SELECT sm.variant_id, -sm.quantity_delta, 'counter_sale', 'counter_sale', sm.reference_id,
           sm.transaction_id, sm.id, sm.posting_date, p_session_user, 'void'
    FROM public.stock_movements sm
    JOIN public.product_variants pv ON pv.id = sm.variant_id
    WHERE sm.transaction_id = p_id AND sm.reference_type = 'counter_sale' AND sm.quantity_delta < 0
      AND pv.track_stock = true
    ORDER BY sm.created_at, sm.id;
    UPDATE public.counter_sale_lines l
    SET posted_after_count = EXISTS (
      SELECT 1 FROM public.stocktake_line_snapshots s
      JOIN public.stocktake_lines sl ON sl.id = s.line_id
      JOIN public.stocktakes st ON st.id = sl.stocktake_id AND st.status <> 'cancelled'
      WHERE sl.variant_id = l.variant_id AND s.captured_at > v_posting)
    WHERE l.sale_id = p_id;
  END IF;
  UPDATE public.counter_sales
  SET status = 'voided', voided_by = p_session_user, voided_at = now(), void_reason = trim(p_reason)
  WHERE id = p_id;
  RETURN public.counter_sale_json(p_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_order_status(p_order uuid, p_status order_status, p_actor uuid)
 RETURNS TABLE(old_status text, new_status text, delivery_fee_azn numeric, total_azn numeric, restocked_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_old_status      public.order_status;
  v_delivery_fee    numeric(10,2);
  v_total           numeric(10,2);
  v_coupon_id       uuid;
  v_store_id        uuid;
  v_deleted_usages  integer := 0;
  v_allowed         boolean := false;
  v_restocked_count integer := 0;
  v_note            text;
  v_rec             record;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required for order status change'
      USING ERRCODE = 'ST054';
  END IF;

  -- Lock the order row to serialize concurrent status changes, restocks, and coupon release.
  SELECT o.status, o.delivery_fee_azn, o.total_azn, o.coupon_id, o.store_id
  INTO v_old_status, v_delivery_fee, v_total, v_coupon_id, v_store_id
  FROM public.orders AS o
  WHERE o.id = p_order
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order
      USING ERRCODE = 'ST050';
  END IF;

  -- Enforce the order status state machine.
  v_allowed := CASE v_old_status
    WHEN 'pending'::public.order_status THEN
      p_status IN ('phone_verified'::public.order_status, 'cancelled'::public.order_status)
    WHEN 'phone_verified'::public.order_status THEN
      p_status IN ('courier_assigned'::public.order_status, 'cancelled'::public.order_status)
    WHEN 'courier_assigned'::public.order_status THEN
      p_status IN ('shipped'::public.order_status, 'cancelled'::public.order_status)
    WHEN 'shipped'::public.order_status THEN
      p_status IN ('delivered'::public.order_status, 'refused_at_delivery'::public.order_status)
    ELSE false
  END;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Invalid order status transition from % to %', v_old_status, p_status
      USING ERRCODE = 'ST052';
  END IF;

  IF p_status IN (
    'courier_assigned'::public.order_status,
    'shipped'::public.order_status,
    'delivered'::public.order_status
  ) AND v_delivery_fee IS NULL THEN
    RAISE EXCEPTION 'Delivery fee must be set before moving order to %', p_status
      USING ERRCODE = 'ST053';
  END IF;

  UPDATE public.orders AS o
  SET status = p_status
  WHERE o.id = p_order
  RETURNING o.delivery_fee_azn, o.total_azn
  INTO v_delivery_fee, v_total;

  INSERT INTO public.order_status_history (
    store_id,
    order_id,
    old_status,
    new_status,
    changed_by
  ) VALUES (
    v_store_id,
    p_order,
    v_old_status::text,
    p_status::text,
    p_actor
  );

  -- Release coupon usage on cancellation only (idempotent via deleted row count).
  IF p_status = 'cancelled'::public.order_status AND v_coupon_id IS NOT NULL THEN
    DELETE FROM public.coupon_usages AS cu
    WHERE cu.order_id = p_order
      AND cu.coupon_id = v_coupon_id
      AND cu.store_id = v_store_id;
    GET DIAGNOSTICS v_deleted_usages = ROW_COUNT;

    IF v_deleted_usages > 0 THEN
      UPDATE public.coupons AS c
      SET used_count = GREATEST(0, c.used_count - v_deleted_usages)
      WHERE c.id = v_coupon_id
        AND c.store_id = v_store_id;
    END IF;
  END IF;

  -- Restock tracked variants once on cancellation or refusal at delivery.
  IF p_status IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status) THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.stock_movements AS sm
      WHERE sm.reference_type = 'order'
        AND sm.reference_id = p_order::text
        AND sm.reason = 'customer_return'::public.stock_movement_reason
    ) THEN
      v_note := CASE
        WHEN p_status = 'cancelled'::public.order_status THEN 'Order cancelled'
        ELSE 'Refused at delivery'
      END;

      FOR v_rec IN
        WITH resolved_lines AS (
          SELECT
            COALESCE(
              oi.variant_id,
              (
                SELECT pv0.id
                FROM public.product_variants AS pv0
                WHERE pv0.product_id = oi.product_id
                  AND pv0.is_default = true
                LIMIT 1
              )
            ) AS resolved_variant_id,
            oi.quantity
          FROM public.order_items AS oi
          WHERE oi.order_id = p_order
        ),
        aggregated AS (
          SELECT
            rl.resolved_variant_id AS variant_id,
            SUM(rl.quantity)::numeric(12,3) AS restock_qty
          FROM resolved_lines AS rl
          WHERE rl.resolved_variant_id IS NOT NULL
          GROUP BY rl.resolved_variant_id
        )
        SELECT agg.variant_id, agg.restock_qty, pv.track_stock
        FROM aggregated AS agg
        JOIN public.product_variants AS pv ON pv.id = agg.variant_id
        ORDER BY pv.id ASC
        FOR UPDATE OF pv
      LOOP
        -- Skip non-tracked variants so trg_apply_stock_movement does not raise ST030.
        IF v_rec.track_stock AND v_rec.restock_qty > 0 THEN
          INSERT INTO public.stock_movements (
            store_id,
            variant_id,
            quantity_delta,
            reason,
            reference_type,
            reference_id,
            actor_id,
            note
          ) VALUES (
            v_store_id,
            v_rec.variant_id,
            v_rec.restock_qty,
            'customer_return'::public.stock_movement_reason,
            'order',
            p_order::text,
            p_actor,
            v_note
          );

          v_restocked_count := v_restocked_count + 1;
        END IF;
      END LOOP;
    END IF;
  END IF;

  old_status := v_old_status::text;
  new_status := p_status::text;
  delivery_fee_azn := v_delivery_fee;
  total_azn := v_total;
  restocked_count := v_restocked_count;
  RETURN NEXT;
END;
$function$;
