-- RBAC v1 QA finding DEF-1 (epic #544): void_counter_sale let a seller void their own sale waiting for approval
-- without counter.manage (for example after the owner moved them to a role without it, or removed them from the team),
-- while withdraw_counter_sale refuses the same person with RB001. The own-sale exemption (rbac-v1 §10.2: a seller
-- withdraws their own waiting sale) now also needs counter.manage. Everything else is the body of
-- 20261221110300_rbac_counter_sale_functions.sql: signature, SECURITY DEFINER, grants and comment are unchanged.
-- Applies to an empty database and to one with data (function only, no rows change).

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
  -- #539 (§10.2): a void needs refunds.approve; the seller's own sale waiting for approval is withdrawn through
  -- withdraw_counter_sale, which calls this function as that seller.
  -- #544 QA DEF-1: the own-sale exemption holds only while the seller still holds counter.manage, as
  -- withdraw_counter_sale requires; a seller moved to a role without it, or no longer on the team, is refused.
  IF NOT public.has_permission(p_session_user, 'refunds.approve') AND NOT (
       public.has_permission(p_session_user, 'counter.manage') AND EXISTS (
       SELECT 1 FROM public.counter_sales cs
       WHERE cs.id = p_id AND cs.cashier_id = p_session_user AND cs.status = 'needs_owner'
         AND cs.needs_owner_reason = 'approval')) THEN
    PERFORM public.require_permission(p_session_user, ARRAY['refunds.approve']);
  END IF;
  IF v_status = 'voided' THEN
    RAISE EXCEPTION 'Counter sale % is already voided', p_id USING ERRCODE = 'ST022';
  END IF;
  -- S11: a sale with a return (posted or waiting) is undone by its returns, never voided (rules §5).
  IF EXISTS (SELECT 1 FROM public.customer_returns r
             WHERE r.sale_id = p_id AND r.status IN ('posted', 'needs_owner')) THEN
    RAISE EXCEPTION 'Counter sale % has a return; it can no longer be voided', p_id USING ERRCODE = 'ST169';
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
COMMENT ON FUNCTION public.void_counter_sale(uuid, text, uuid) IS 'perm:refunds.approve';
