-- S6 till payments (docs/design-notes/s6-till-payments.md §2–§3, rules §5–§6).
-- 1. post_pending_counter_sale: a seller's sale held for the owner's approval (needs_owner_reason 'approval') takes
--    its cost at approval too, like a sale held for stock (#316); its stock, cost and debt count from the approval.
--    A held debt sale takes the debt lock and is refused when the limit that applies is now 0 (ST091, audit M3).
-- 2. void_counter_sale: a posted sale with a debt leg is voided under the store's debt lock (counter_debt_lock,
--    after the variant locks), and is refused (ST087) when the customer's repayments would then be more than their
--    debt (the balance would go below 0: rules §6, repayments never exceed the debt).
-- Source: 20261214140300_void_day_of_approved_sale.sql. Signatures, SECURITY DEFINER and grants unchanged.
-- Functions only: the same on an empty database and on one with rows.

CREATE OR REPLACE FUNCTION public.void_counter_sale(p_id uuid, p_reason text, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_status text;
  v_posting timestamptz;
  v_resolved timestamptz;
  v_customer uuid;
  v_debt numeric(12,2);
  v_balance numeric(12,2);
BEGIN
  -- Lock order (design note S4): 1. the sale row; 2. its variants by id, before the reversing movements;
  -- 3. cost rows only after, through the movement trigger.
  -- Stock audit AR-18: the sale must belong to the caller's store.
  PERFORM public.assert_row_in_store('counter_sales', p_id);
  IF p_reason IS NULL OR char_length(trim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'A void needs a reason' USING ERRCODE = 'ST026';
  END IF;
  SELECT status, posting_date, resolved_at INTO v_status, v_posting, v_resolved
  FROM public.counter_sales WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Counter sale not found: %', p_id USING ERRCODE = 'ST016';
  END IF;
  IF v_status = 'voided' THEN
    RAISE EXCEPTION 'Counter sale % is already voided', p_id USING ERRCODE = 'ST022';
  END IF;
  -- Rule §5: a posted sale is voided only on the Asia/Baku day it was posted; after that it is undone by a return.
  -- A sale held for the owner moved no stock and may be voided on any day. A held sale the owner approved was
  -- posted on the day of the approval (resolved_at), when its stock and cost took effect (S4 audit finding 4).
  IF v_status = 'posted'
     AND (COALESCE(v_resolved, v_posting) AT TIME ZONE 'Asia/Baku')::date <> (now() AT TIME ZONE 'Asia/Baku')::date THEN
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
    -- S6: the debt leg leaves the customer's debt; repayments may not end up above the debt (ST087).
    SELECT cs.customer_id, p.amount INTO v_customer, v_debt
    FROM public.counter_sales cs
    JOIN public.counter_sale_payments p ON p.sale_id = cs.id AND p.method = 'debt'
    WHERE cs.id = p_id;
    IF v_debt IS NOT NULL AND v_customer IS NOT NULL THEN
      PERFORM public.counter_debt_lock(public.default_store_id());
      SELECT d.balance INTO v_balance FROM public.counter_customer_debts(public.default_store_id(), v_customer) d;
      IF COALESCE(v_balance, 0) - v_debt < 0 THEN
        RAISE EXCEPTION 'Voiding sale % would leave the customer''s repayments above their debt', p_id
          USING ERRCODE = 'ST087';
      END IF;
    END IF;
  END IF;
  UPDATE public.counter_sales
  SET status = 'voided', voided_by = p_session_user, voided_at = now(), void_reason = trim(p_reason)
  WHERE id = p_id;
  RETURN public.counter_sale_json(p_id);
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
  -- S6 (audit M3): a held debt sale takes the debt lock after the variant locks, like post_counter_sale, and a limit
  -- of 0 that applies now refuses it, the owner's approval too (rules §5): ST091.
  IF EXISTS (SELECT 1 FROM public.counter_sale_payments p WHERE p.sale_id = p_id AND p.method = 'debt') THEN
    PERFORM public.counter_debt_lock(public.default_store_id());
    IF EXISTS (
      SELECT 1 FROM public.counter_sales cs
      JOIN public.counter_customer_debts(public.default_store_id(), cs.customer_id) d ON true
      WHERE cs.id = p_id AND d.effective_limit = 0
    ) THEN
      RAISE EXCEPTION 'Debt is turned off for this customer (limit 0)' USING ERRCODE = 'ST091';
    END IF;
  END IF;
  -- #316 (Ilkin 2026-12-13): a sale parked because stock was short takes its cost now, at approval,
  -- so goods received in between are what it costs. The engine then books the movement at that cost.
  -- S6: a sale held for the owner's approval takes its cost at approval the same way.
  IF v_reason IN ('on_hand', 'approval') THEN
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
  -- Rules §3: every movement takes the time it is posted; the approval posts the stock now (S4 audit finding 4).
  SELECT csl.variant_id, -csl.quantity, 'counter_sale', 'counter_sale', p_id::text, p_id, now(), p_session_user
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
