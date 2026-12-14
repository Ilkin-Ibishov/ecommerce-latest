-- S4 WP2 (design note docs/archive/design-notes/s4-stock-flows.md §2, rule §3): a till line may carry the seller's count
-- "I counted, there are N" (counted_quantity). post_counter_sale writes it as a stocktake_correction of N - on hand by
-- the seller, inside the sale's savepoint, before the sale's own movements; a sale still short after it is held for
-- the owner as before and keeps no correction. ST077: not one line per tracked item, or N not above on hand or above
-- the cart's quantity. ST078: the item has an active reservation. Sale movements are now inserted by variant id
-- (S4 lock order). Source: 20261213210410_sales_cost_once.sql; signature, SECURITY DEFINER and grants unchanged.
-- Function only: applies the same way to an empty database and to one with rows.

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
  v_corrections jsonb;
BEGIN
  -- Lock order (design note S4): 1. the sale is its own insert; 2. every variant of the sale, by id, before any
  -- movement; 3. cost rows (counter_sale_line_costs, variant_costs) only after, through the line and movement triggers.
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
  -- S4 till correction (rule §3): "I counted, there are N" on a line, at most once per item, for a tracked item
  -- with no active reservation, N whole, above the locked on hand and at most the cart's quantity of that item.
  SELECT jsonb_agg(jsonb_build_object('variant_id', c.variant_id, 'counted', c.counted) ORDER BY c.variant_id)
  INTO v_corrections
  FROM (
    SELECT (l->>'variant_id')::uuid AS variant_id, (l->>'counted_quantity')::integer AS counted
    FROM jsonb_array_elements(p_sale->'lines') l
    WHERE jsonb_typeof(l->'counted_quantity') IS DISTINCT FROM 'null' AND l ? 'counted_quantity'
  ) c;
  IF v_corrections IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM jsonb_to_recordset(v_corrections) AS c(variant_id uuid, counted integer)
      GROUP BY c.variant_id HAVING count(*) > 1
    ) OR EXISTS (
      SELECT 1 FROM jsonb_to_recordset(v_corrections) AS c(variant_id uuid, counted integer)
      JOIN public.product_variants pv ON pv.id = c.variant_id
      WHERE pv.track_stock IS NOT TRUE
    ) THEN
      RAISE EXCEPTION 'A till correction needs one line per stock-tracked item' USING ERRCODE = 'ST077';
    END IF;
    IF EXISTS (
      SELECT 1 FROM jsonb_to_recordset(v_corrections) AS c(variant_id uuid, counted integer)
      JOIN public.reservations r ON r.variant_id = c.variant_id AND r.status = 'active'
    ) THEN
      RAISE EXCEPTION 'An item with an active reservation cannot be corrected at the till' USING ERRCODE = 'ST078';
    END IF;
    IF EXISTS (
      SELECT 1 FROM jsonb_to_recordset(v_corrections) AS c(variant_id uuid, counted integer)
      JOIN public.product_variants pv ON pv.id = c.variant_id
      WHERE c.counted IS NULL OR c.counted <= pv.on_hand
         OR c.counted > (SELECT sum((x->>'quantity')::integer) FROM jsonb_array_elements(p_sale->'lines') x
                         WHERE (x->>'variant_id')::uuid = c.variant_id)
    ) THEN
      RAISE EXCEPTION 'A till correction must be above on hand and at most the cart quantity' USING ERRCODE = 'ST077';
    END IF;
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
  -- The correction and the sale share one savepoint: a sale still short parks needs_owner and keeps no correction.
  BEGIN
    INSERT INTO public.stock_movements (
      variant_id, quantity_delta, reason, reference_type, reference_id, transaction_id, posting_date, actor_id, note
    )
    SELECT c.variant_id, c.counted - pv.on_hand, 'stocktake_correction', 'counter_sale', v_id::text, v_id, v_posting,
           p_session_user, 'Till correction'
    FROM jsonb_to_recordset(COALESCE(v_corrections, '[]'::jsonb)) AS c(variant_id uuid, counted integer)
    JOIN public.product_variants pv ON pv.id = c.variant_id
    ORDER BY c.variant_id;
    INSERT INTO public.stock_movements (
      variant_id, quantity_delta, reason, reference_type, reference_id, transaction_id, posting_date, actor_id
    )
    SELECT csl.variant_id, -csl.quantity, 'counter_sale', 'counter_sale', v_id::text, v_id, v_posting, p_session_user
    FROM public.counter_sale_lines csl
    JOIN public.product_variants pv ON pv.id = csl.variant_id
    WHERE csl.sale_id = v_id AND pv.track_stock = true
    ORDER BY csl.variant_id, csl.line_no;
  EXCEPTION WHEN SQLSTATE 'ST001' THEN
    UPDATE public.counter_sales SET status = 'needs_owner', needs_owner_reason = 'on_hand' WHERE id = v_id;
  END;
  RETURN public.counter_sale_json(v_id) || jsonb_build_object('replayed', false);
END;
$function$;

