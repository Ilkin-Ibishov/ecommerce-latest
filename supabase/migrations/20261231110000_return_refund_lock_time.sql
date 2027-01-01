-- #818 (follow-up of #807, docs/rules/05-counter.md §5): close the race window between a return of a debt sale and a
-- repayment or write-off that commits while the return waits for the debt lock.
-- customer_returns.posted_at is now(), the return transaction's start, taken before customer_return_post takes
-- counter_debt_lock. A repayment that commits between the two is counted by the return's split (it may give money
-- back for it), yet reverse_counter_debt_entry compared only posted_at with the entry's created_at, so that repayment
-- stayed reversible.
-- 1. customer_return_post stamps its refund rows with clock_timestamp(), read after the debt lock, in place of the
--    column default now(). Nothing else reads customer_return_refunds.created_at.
--    Source: 20261216110300_s11_return_functions.sql (its latest definition).
-- 2. reverse_counter_debt_entry also refuses (ST092) when a posted return of the customer's debt sales has a refund
--    row stamped after the entry. Its posted_at test stays, so nothing it refused before is allowed now.
--    Source: 20261228150000_write_off_return.sql.
-- Rows already written keep their times (their refund rows carry the transaction's start, as before). Signatures,
-- SECURITY DEFINER, search_path, owners, comments and grants unchanged. The same on an empty database and on one with
-- rows.
-- Rollback: supabase/rollbacks/20261231110000_return_refund_lock_time.down.sql

CREATE OR REPLACE FUNCTION public.customer_return_post(p_id uuid, p_actor uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_r public.customer_returns%ROWTYPE;
  v_l record;
  v_orig uuid;
  v_moved boolean;
  v_customer uuid;
  v_split record;
BEGIN
  SELECT r.* INTO v_r FROM public.customer_returns r WHERE r.id = p_id;
  PERFORM 1 FROM public.product_variants pv
  WHERE pv.id IN (SELECT l.variant_id FROM public.customer_return_lines l WHERE l.return_id = p_id)
  ORDER BY pv.id
  FOR UPDATE;
  FOR v_l IN
    SELECT l.id, l.variant_id, l.quantity, l.reason, pv.track_stock
    FROM public.customer_return_lines l
    JOIN public.product_variants pv ON pv.id = l.variant_id
    WHERE l.return_id = p_id
    ORDER BY l.variant_id, l.line_no NULLS LAST, l.order_item_id
  LOOP
    v_moved := false;
    IF v_l.track_stock AND v_r.source = 'counter_sale' THEN
      SELECT sm.id INTO v_orig FROM public.stock_movements sm
      WHERE sm.transaction_id = v_r.sale_id AND sm.reference_type = 'counter_sale' AND sm.reason = 'counter_sale'
        AND sm.quantity_delta < 0 AND sm.correlation_id IS NULL AND sm.variant_id = v_l.variant_id
      ORDER BY sm.created_at, sm.id
      LIMIT 1;
      IF FOUND THEN
        INSERT INTO public.stock_movements (
          variant_id, quantity_delta, reason, reference_type, reference_id, transaction_id, correlation_id,
          posting_date, actor_id, note)
        VALUES (v_l.variant_id, v_l.quantity, 'customer_return', 'counter_sale', v_r.sale_id::text, v_r.sale_id,
          v_orig, now(), p_actor, 'return:' || v_r.return_number);
        v_moved := true;
      END IF;
    ELSIF v_l.track_stock AND v_r.source = 'order' THEN
      IF EXISTS (SELECT 1 FROM public.stock_movements sm
                 WHERE sm.reference_type = 'order' AND sm.reference_id = v_r.order_id::text
                   AND sm.reason = 'online_sale' AND sm.variant_id = v_l.variant_id) THEN
        INSERT INTO public.stock_movements (
          variant_id, quantity_delta, reason, reference_type, reference_id, transaction_id, posting_date, actor_id,
          note)
        VALUES (v_l.variant_id, v_l.quantity, 'customer_return', 'order', v_r.order_id::text, v_r.id, now(), p_actor,
          'return:' || v_r.return_number);
        v_moved := true;
      END IF;
    END IF;
    IF v_moved AND v_l.reason IN ('faulty', 'damaged') THEN
      INSERT INTO public.stock_movements (
        variant_id, quantity_delta, reason, reference_type, reference_id, transaction_id, posting_date, actor_id, note)
      VALUES (v_l.variant_id, -v_l.quantity, 'damage_write_off', 'customer_return', v_r.id::text, v_r.id, now(),
        p_actor, v_l.reason || ': return ' || v_r.return_number);
    END IF;
  END LOOP;

  IF v_r.source = 'counter_sale' THEN
    SELECT cs.customer_id INTO v_customer FROM public.counter_sales cs WHERE cs.id = v_r.sale_id;
    IF EXISTS (SELECT 1 FROM public.counter_sale_payments p WHERE p.sale_id = v_r.sale_id AND p.method = 'debt') THEN
      PERFORM public.counter_debt_lock(v_r.store_id);
    END IF;
    FOR v_split IN SELECT s.method, s.amount FROM public.counter_return_split(v_r.sale_id, v_r.refund_total) s LOOP
      -- #818: the refund rows carry the moment the split was read, after the debt lock, not the transaction's start.
      INSERT INTO public.customer_return_refunds (store_id, return_id, method, amount, created_at)
      VALUES (v_r.store_id, v_r.id, v_split.method, v_split.amount, clock_timestamp());
      IF v_split.method = 'debt' THEN
        INSERT INTO public.counter_debt_entries (store_id, customer_id, kind, amount, reason, return_id, actor_id)
        VALUES (v_r.store_id, v_customer, 'return', v_split.amount, 'return ' || v_r.return_number, v_r.id, p_actor);
      END IF;
    END LOOP;
  ELSIF v_r.refund_total > 0 THEN
    INSERT INTO public.customer_return_refunds (store_id, return_id, method, amount)
    VALUES (v_r.store_id, v_r.id, v_r.order_method, v_r.refund_total);
  END IF;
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
  v_role := public.require_permission(p_session_user, ARRAY['money.out']);
  IF COALESCE(trim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'A reversal needs a reason' USING ERRCODE = 'ST090';
  END IF;
  PERFORM public.counter_debt_lock(v_store);
  SELECT e.* INTO v_entry FROM public.counter_debt_entries e WHERE e.id = p_entry_id AND e.store_id = v_store;
  IF NOT FOUND OR v_entry.kind IN ('reversal', 'return')
     OR EXISTS (SELECT 1 FROM public.counter_debt_entries r WHERE r.reverses_entry_id = p_entry_id) THEN
    RAISE EXCEPTION 'Debt entry % cannot be reversed', p_entry_id USING ERRCODE = 'ST092';
  END IF;
  -- #807: a write-off that returns already took off (goods back) cannot be reversed past that, or the loss would go
  -- below zero and the customer would owe for goods they gave back.
  -- Reversing a repayment moves later write-offs onto older sales, so it is checked the same way. And once a return
  -- of the customer's debt sales posted after the entry, that return may already have given its money back or used its
  -- write-off, so the entry stays (a reversal is for a mistake, found before the goods come back).
  IF v_entry.kind IN ('repayment', 'write_off') AND (
       EXISTS (SELECT 1 FROM public.counter_sales cs
               WHERE cs.store_id = v_store AND cs.customer_id = v_entry.customer_id
                 AND public.counter_sale_write_off_left(cs.id, p_entry_id) < 0)
       OR EXISTS (SELECT 1 FROM public.customer_returns r
                  JOIN public.counter_sales cs ON cs.id = r.sale_id
                  WHERE cs.store_id = v_store AND cs.customer_id = v_entry.customer_id AND r.status = 'posted'
                    -- #818: posted_at is the return transaction's start, before it took the debt lock; its refund
                    -- rows carry the moment it read the debt, so an entry committed in between counts as before it.
                    -- posted_at stays for returns with no refund row and for rows written before #818.
                    AND (r.posted_at > v_entry.created_at
                         OR EXISTS (SELECT 1 FROM public.customer_return_refunds rf
                                    WHERE rf.return_id = r.id AND rf.created_at > v_entry.created_at))
                    AND EXISTS (SELECT 1 FROM public.counter_sale_payments p
                                WHERE p.sale_id = cs.id AND p.method = 'debt'))) THEN
    RAISE EXCEPTION 'Debt entry % cannot be reversed', p_entry_id USING ERRCODE = 'ST092';
  END IF;
  INSERT INTO public.counter_debt_entries (store_id, customer_id, kind, amount, reason, reverses_entry_id, actor_id)
  VALUES (v_store, v_entry.customer_id, 'reversal', v_entry.amount, trim(p_reason), p_entry_id, p_session_user)
  RETURNING id INTO v_id;
  RETURN (SELECT to_jsonb(d) || jsonb_build_object('entry_id', v_id)
          FROM public.counter_customer_debts(v_store, v_entry.customer_id) d);
END;
$function$;
