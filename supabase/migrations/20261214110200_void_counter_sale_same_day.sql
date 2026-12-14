-- S4 WP2 (design note docs/archive/design-notes/s4-stock-flows.md §2, rule §5): the owner voids a posted till sale only on
-- the Asia/Baku calendar day it was posted (stores have no time-zone setting; v1 serves Azerbaijan, as the dashboard
-- and margin report already assume). A later day raises ST079 and changes nothing. A needs_owner sale may be voided on
-- any day. Reversing movements now go in by variant id (S4 lock order). The void still reverses only the sale's own
-- negative counter_sale movements, so a till correction stays.
-- Source: 20261213210410_sales_cost_once.sql; signature, SECURITY DEFINER and grants unchanged.
-- Function only: applies the same way to an empty database and to one with rows.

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
  -- Lock order (design note S4): 1. the sale row; 2. its variants by id, before the reversing movements;
  -- 3. cost rows only after, through the movement trigger.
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
  -- Rule §5: a posted sale is voided only on the Asia/Baku day it was posted; after that it is undone by a return.
  -- A sale held for the owner moved no stock and may be voided on any day.
  IF v_status = 'posted'
     AND (v_posting AT TIME ZONE 'Asia/Baku')::date <> (now() AT TIME ZONE 'Asia/Baku')::date THEN
    RAISE EXCEPTION 'Counter sale % was posted on an earlier day; it can no longer be voided', p_id
      USING ERRCODE = 'ST079';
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
    ORDER BY sm.variant_id, sm.created_at, sm.id;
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

