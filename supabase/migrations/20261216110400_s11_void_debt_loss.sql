-- S11 returns (design note s11-returns §5): three functions learn about returns.
-- 1. void_counter_sale refuses a sale that has a posted or waiting return (ST169): it is undone by its returns.
--    Source: 20261214160700_s6_pending_and_void_debt.sql.
-- 2. reverse_counter_debt_entry refuses a 'return' debt entry: it belongs to its return, which is never undone.
--    Source: 20261214160500_s6_counter_debt_functions.sql.
-- 3. get_loss_report counts 'faulty' write-offs (a faulty unit a customer returned) under their own reason.
--    Source: 20261214120400_loss_report.sql; still owned by store_api (CREATE OR REPLACE keeps the owner).
-- Signatures, SECURITY DEFINER and grants unchanged. Functions only: the same on an empty database and on one with
-- rows.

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

CREATE OR REPLACE FUNCTION public.reverse_counter_debt_entry(p_entry_id uuid, p_reason text, p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid;
  v_entry public.counter_debt_entries%ROWTYPE;
  v_role text;
  v_id uuid;
BEGIN
  PERFORM public.assert_row_in_store('counter_debt_entries', p_entry_id);
  v_store := public.default_store_id();
  SELECT u.role INTO v_role FROM public.users u WHERE u.id = p_session_user AND u.store_id = v_store;
  IF v_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Only the owner reverses a debt entry' USING ERRCODE = 'ST089';
  END IF;
  IF COALESCE(trim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'A reversal needs a reason' USING ERRCODE = 'ST090';
  END IF;
  PERFORM public.counter_debt_lock(v_store);
  SELECT e.* INTO v_entry FROM public.counter_debt_entries e WHERE e.id = p_entry_id AND e.store_id = v_store;
  IF NOT FOUND OR v_entry.kind IN ('reversal', 'return')
     OR EXISTS (SELECT 1 FROM public.counter_debt_entries r WHERE r.reverses_entry_id = p_entry_id) THEN
    RAISE EXCEPTION 'Debt entry % cannot be reversed', p_entry_id USING ERRCODE = 'ST092';
  END IF;
  INSERT INTO public.counter_debt_entries (store_id, customer_id, kind, amount, reason, reverses_entry_id, actor_id)
  VALUES (v_store, v_entry.customer_id, 'reversal', v_entry.amount, trim(p_reason), p_entry_id, p_session_user)
  RETURNING id INTO v_id;
  RETURN (SELECT to_jsonb(d) || jsonb_build_object('entry_id', v_id)
          FROM public.counter_customer_debts(v_store, v_entry.customer_id) d);
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_loss_report(p_from date, p_to date)
RETURNS TABLE(actor_id uuid, kind text, reason text, units numeric, value numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH bounds AS (
    SELECT (p_from::timestamp AT TIME ZONE 'Asia/Baku') AS t0,
           ((p_to + 1)::timestamp AT TIME ZONE 'Asia/Baku') AS t1
  ), moves AS (
    SELECT sm.actor_id,
      CASE
        WHEN sm.reason = 'damage_write_off' THEN 'write_off'
        WHEN sm.reference_type = 'counter_sale' THEN 'till_correction'
        WHEN sm.quantity_delta < 0 THEN 'stocktake_down'
        ELSE 'stocktake_up'
      END AS kind,
      CASE WHEN sm.reason = 'damage_write_off' THEN
        CASE WHEN btrim(split_part(COALESCE(sm.note, ''), ':', 1))
                  IN ('damaged', 'faulty', 'lost', 'expired', 'sample_gift', 'personal_use', 'decor')
             THEN btrim(split_part(sm.note, ':', 1)) ELSE 'other' END
      END AS reason,
      abs(sm.quantity_delta) AS units,
      COALESCE(smc.total_cost, 0) AS value
    FROM public.stock_movements sm
    CROSS JOIN bounds b
    LEFT JOIN public.stock_movement_costs smc ON smc.movement_id = sm.id
    WHERE sm.posting_date >= b.t0 AND sm.posting_date < b.t1
      AND (sm.reason = 'damage_write_off'
           OR (sm.reason = 'stocktake_correction' AND sm.reference_type IN ('counter_sale', 'stocktake')))
  ), voids AS (
    SELECT cs.cashier_id AS actor_id, 'void'::text AS kind, NULL::text AS reason,
      (SELECT COALESCE(sum(csl.quantity), 0) FROM public.counter_sale_lines csl WHERE csl.sale_id = cs.id)::numeric AS units,
      cs.total_amount AS value
    FROM public.counter_sales cs
    CROSS JOIN bounds b
    WHERE cs.status = 'voided' AND cs.voided_at >= b.t0 AND cs.voided_at < b.t1
  ), courier AS (
    SELECT NULL::uuid AS actor_id,
      CASE WHEN e.kind = 'waived' THEN 'courier_waived' ELSE 'courier_not_returned' END AS kind,
      NULL::text AS reason,
      COALESCE(e.quantity, 0)::numeric AS units,
      e.amount AS value
    FROM public.order_courier_events e
    CROSS JOIN bounds b
    WHERE e.kind IN ('not_returned', 'waived') AND e.created_at >= b.t0 AND e.created_at < b.t1
  ), all_rows AS (
    SELECT m.actor_id, m.kind, m.reason, m.units, m.value FROM moves m
    UNION ALL SELECT v.actor_id, v.kind, v.reason, v.units, v.value FROM voids v
    UNION ALL SELECT c.actor_id, c.kind, c.reason, c.units, c.value FROM courier c
  )
  SELECT a.actor_id, a.kind, a.reason, sum(a.units), sum(a.value)
  FROM all_rows a
  GROUP BY a.actor_id, a.kind, a.reason
  ORDER BY a.actor_id NULLS LAST, a.kind, a.reason NULLS FIRST;
$function$;
