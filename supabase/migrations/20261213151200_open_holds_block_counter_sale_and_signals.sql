-- Stock audit 2026-12-13, AR-07: an active reservation holds its stock until a person fulfils or releases it.
-- Business rule §1: nothing expires by itself. Before this, every availability check skipped holds whose
-- expires_at had passed, so a deposit hold silently stopped protecting the item on its date and the item could be
-- sold to someone else. expires_at stays as the "hold until" date the owner sees; reservations_view still shows
-- such a hold as 'expired' so the owner can decide, but nothing changes on its own.
-- Bodies, SECURITY DEFINER, search_path and owners come from pg_get_functiondef after 20261208160000.
-- Only the expires_at predicate changes. Grants stay as they are. No data changes, so it applies the same way to an
-- empty database and to one with rows.
-- This file: post_counter_sale and get_low_stock_signals.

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
  v_var record;
BEGIN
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
    FOR v_var IN
      SELECT DISTINCT csl.variant_id
      FROM public.counter_sale_lines csl
      JOIN public.product_variants pv ON pv.id = csl.variant_id
      WHERE csl.sale_id = v_id AND pv.track_stock = true
      ORDER BY 1
    LOOP
      PERFORM public.recompute_variant_cost(v_var.variant_id, v_posting);
    END LOOP;
  EXCEPTION WHEN SQLSTATE 'ST001' THEN
    UPDATE public.counter_sales SET status = 'needs_owner', needs_owner_reason = 'on_hand' WHERE id = v_id;
  END;
  RETURN public.counter_sale_json(v_id) || jsonb_build_object('replayed', false);
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_low_stock_signals(p_search text DEFAULT NULL::text, p_status text DEFAULT NULL::text)
 RETURNS TABLE(variant_id uuid, product_id uuid, product_title text, variant_sku text, barcode text, unit_of_measure text, on_hand numeric, reserved_quantity numeric, available_quantity numeric, threshold numeric, status text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_global_threshold numeric;
BEGIN
  SELECT NULLIF(ss.value, '')::numeric INTO v_global_threshold
  FROM public.store_settings ss WHERE ss.key = 'low_stock_threshold';
  v_global_threshold := COALESCE(v_global_threshold, 10);
  RETURN QUERY
  WITH variant_avail AS (
    SELECT
      pv.id AS v_id,
      pv.product_id AS p_id,
      pv.sku AS v_sku,
      pv.unit_of_measure AS v_uom,
      pv.on_hand AS v_on_hand,
      COALESCE(r.reserved, 0)::numeric(12,3) AS v_reserved,
      GREATEST(0, pv.on_hand - COALESCE(r.reserved, 0))::numeric(12,3) AS v_available,
      COALESCE(pv.low_stock_threshold, v_global_threshold) AS v_thresh
    FROM public.product_variants pv
    JOIN public.products p ON p.id = pv.product_id
    LEFT JOIN (
      SELECT res.variant_id, SUM(res.quantity) AS reserved
      FROM public.reservations res
      WHERE res.status = 'active'
      GROUP BY res.variant_id
    ) r ON r.variant_id = pv.id
    WHERE pv.track_stock = true
  )
  SELECT
    va.v_id,
    va.p_id,
    (SELECT pt.title FROM public.product_translations pt
     WHERE pt.product_id = va.p_id ORDER BY (pt.lang_code = 'az') DESC, pt.lang_code LIMIT 1),
    va.v_sku,
    (SELECT vb.barcode FROM public.variant_barcodes vb
     WHERE vb.variant_id = va.v_id ORDER BY vb.created_at LIMIT 1),
    va.v_uom,
    va.v_on_hand,
    va.v_reserved,
    va.v_available,
    va.v_thresh,
    CASE WHEN va.v_available <= 0 THEN 'out' ELSE 'low' END AS status
  FROM variant_avail va
  WHERE va.v_available <= va.v_thresh
    AND (p_status IS NULL
         OR (p_status = 'out' AND va.v_available <= 0)
         OR (p_status = 'low' AND va.v_available > 0))
    AND (p_search IS NULL OR char_length(trim(p_search)) = 0
         OR va.v_sku ILIKE '%' || trim(p_search) || '%'
         OR EXISTS (
              SELECT 1 FROM public.product_translations pt
              WHERE pt.product_id = va.p_id AND pt.title ILIKE '%' || trim(p_search) || '%'
            )
         OR EXISTS (
              SELECT 1 FROM public.variant_barcodes vb
              WHERE vb.variant_id = va.v_id AND vb.barcode ILIKE '%' || trim(p_search) || '%'
            ))
  ORDER BY (va.v_available <= 0) DESC, va.v_available ASC;
END;
$function$;
