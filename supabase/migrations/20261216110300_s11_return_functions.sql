-- S11 returns (docs/archive/tasks/s11-returns.md, design note s11-returns §2–§4, rules §5, §4, §11): record, post, approve
-- and reject a customer return.
--   create_customer_return(payload, request_key, payload_hash, actor)
--       The owner's return posts at once; a seller's return waits for the owner (needs_owner), moving nothing.
--       The same Idempotency-Key with the same body answers the first result (replayed); with another body ST020.
--   approve_customer_return(id, actor) / reject_customer_return(id, reason, actor)
--       Owner only. Approval posts the return dated now; a rejection keeps the row with its reason.
--   customer_return_json(id)  the return with its lines and refunds, for the screens.
-- Posting (customer_return_post, internal): per line, units that left the shop come back in: a till line at the
-- cost its sale movement went out at (correlation_id), an order line at its order cost. A faulty or damaged unit is
-- written off at once (damage_write_off, note 'faulty: return N' / 'damaged: return N', reference 'customer_return'),
-- so it shows on the loss report and never on the shelf. A line whose variant does not track stock, or that moved no
-- stock when sold, is refunded without a movement. Then the refund rows: a till sale's split (counter_return_split,
-- debt lowered by a 'return' debt entry), an order's one method.
-- Lock order (design note S4/S6): the sale or order row, then variants by id, then the store's debt lock.
-- Functions and one constraint widened: the same on an empty database and on one with rows.

ALTER TABLE public.stock_movements DROP CONSTRAINT stock_movements_reference_type_check;
ALTER TABLE public.stock_movements ADD CONSTRAINT stock_movements_reference_type_check
  CHECK (reference_type = ANY (ARRAY['order'::text, 'goods_receipt_line'::text, 'purchase_order'::text,
    'stocktake'::text, 'manual'::text, 'reservation'::text, 'counter_sale'::text,
    'assembly_confirm'::text, 'assembly_batch'::text, 'assembly_break'::text, 'customer_return'::text]));

CREATE FUNCTION public.customer_return_json(p_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT to_jsonb(r) || jsonb_build_object(
    'sale_number', (SELECT cs.sale_number FROM public.counter_sales cs WHERE cs.id = r.sale_id),
    'lines', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', l.id, 'line_no', l.line_no, 'order_item_id', l.order_item_id, 'variant_id', l.variant_id,
        'sku', pv.sku, 'product_id', pv.product_id,
        'quantity', l.quantity, 'reason', l.reason, 'refund_amount', l.refund_amount)
        ORDER BY l.line_no NULLS LAST, l.created_at, l.id)
      FROM public.customer_return_lines l
      JOIN public.product_variants pv ON pv.id = l.variant_id
      WHERE l.return_id = r.id), '[]'::jsonb),
    'refunds', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('method', f.method, 'amount', f.amount)
        ORDER BY array_position(ARRAY['debt', 'card', 'card_to_card', 'cash'], f.method))
      FROM public.customer_return_refunds f WHERE f.return_id = r.id), '[]'::jsonb))
  FROM public.customer_returns r
  WHERE r.id = p_id AND r.store_id = public.default_store_id()
$function$;
REVOKE ALL ON FUNCTION public.customer_return_json(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_return_json(uuid) TO service_role, store_api;

CREATE FUNCTION public.customer_return_post(p_id uuid, p_actor uuid)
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
      INSERT INTO public.customer_return_refunds (store_id, return_id, method, amount)
      VALUES (v_r.store_id, v_r.id, v_split.method, v_split.amount);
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
REVOKE ALL ON FUNCTION public.customer_return_post(uuid, uuid) FROM PUBLIC, anon, authenticated, store_api;

CREATE FUNCTION public.create_customer_return(
  p_payload jsonb, p_request_key text, p_payload_hash text, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_role text;
  v_existing public.customer_returns%ROWTYPE;
  v_plan jsonb;
  v_id uuid := pg_catalog.gen_random_uuid();
  v_number bigint;
  v_note text := NULLIF(btrim(COALESCE(p_payload->>'note', '')), '');
BEGIN
  SELECT u.role INTO v_role FROM public.users u WHERE u.id = p_actor AND u.store_id = v_store;
  IF v_role IS NULL OR v_role NOT IN ('admin', 'staff') THEN
    RAISE EXCEPTION 'Only the owner or a seller records a return' USING ERRCODE = 'ST162';
  END IF;
  IF COALESCE(char_length(p_request_key), 0) NOT BETWEEN 1 AND 200
     OR COALESCE(char_length(p_payload_hash), 0) = 0 THEN
    RAISE EXCEPTION 'A return needs an Idempotency-Key' USING ERRCODE = 'ST160';
  END IF;
  SELECT r.* INTO v_existing FROM public.customer_returns r
  WHERE r.store_id = v_store AND r.request_key = p_request_key;
  IF FOUND THEN
    IF v_existing.payload_hash <> p_payload_hash THEN
      RAISE EXCEPTION 'This Idempotency-Key was used for another return' USING ERRCODE = 'ST020';
    END IF;
    RETURN public.customer_return_json(v_existing.id) || jsonb_build_object('replayed', true);
  END IF;

  v_plan := public.customer_return_plan(p_payload, p_actor, true);
  v_number := public.next_store_counter(v_store, 'customer_return');
  BEGIN
    INSERT INTO public.customer_returns (
      id, store_id, return_number, source, sale_id, order_id, status, refund_total, fee_refund, order_method, note,
      request_key, payload_hash, created_by, posted_at)
    VALUES (
      v_id, v_store, v_number, v_plan->>'source', (v_plan->>'sale_id')::uuid, (v_plan->>'order_id')::uuid,
      CASE WHEN v_role = 'admin' THEN 'posted' ELSE 'needs_owner' END,
      (v_plan->>'refund_total')::numeric, (v_plan->>'fee_refund')::numeric, v_plan->>'order_method', v_note,
      p_request_key, p_payload_hash, p_actor, CASE WHEN v_role = 'admin' THEN now() END);
  EXCEPTION WHEN unique_violation THEN
    -- Two requests with one key at once: the second answers as the first did (or ST020 for another body).
    SELECT r.* INTO v_existing FROM public.customer_returns r
    WHERE r.store_id = v_store AND r.request_key = p_request_key;
    IF NOT FOUND THEN
      RAISE;
    END IF;
    IF v_existing.payload_hash <> p_payload_hash THEN
      RAISE EXCEPTION 'This Idempotency-Key was used for another return' USING ERRCODE = 'ST020';
    END IF;
    RETURN public.customer_return_json(v_existing.id) || jsonb_build_object('replayed', true);
  END;
  INSERT INTO public.customer_return_lines (
    store_id, return_id, line_no, order_item_id, variant_id, quantity, reason, refund_amount)
  SELECT v_store, v_id, (e->>'line_no')::integer, (e->>'order_item_id')::uuid, (e->>'variant_id')::uuid,
    (e->>'quantity')::integer, e->>'reason', (e->>'refund_amount')::numeric
  FROM jsonb_array_elements(v_plan->'lines') e;
  IF v_role = 'admin' THEN
    PERFORM public.customer_return_post(v_id, p_actor);
  END IF;
  RETURN public.customer_return_json(v_id) || jsonb_build_object('replayed', false);
END;
$function$;
REVOKE ALL ON FUNCTION public.create_customer_return(jsonb, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_customer_return(jsonb, text, text, uuid) TO service_role, store_api;

-- What a return would be, without recording it (the screen's preview). Same checks, no locks, nothing written.
CREATE FUNCTION public.preview_customer_return(p_payload jsonb, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_role text;
BEGIN
  SELECT u.role INTO v_role FROM public.users u WHERE u.id = p_actor AND u.store_id = public.default_store_id();
  IF v_role IS NULL OR v_role NOT IN ('admin', 'staff') THEN
    RAISE EXCEPTION 'Only the owner or a seller records a return' USING ERRCODE = 'ST162';
  END IF;
  RETURN public.customer_return_plan(p_payload, p_actor, false)
    || jsonb_build_object('waits_for_owner', v_role <> 'admin');
END;
$function$;
REVOKE ALL ON FUNCTION public.preview_customer_return(jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.preview_customer_return(jsonb, uuid) TO service_role, store_api;

CREATE FUNCTION public.approve_customer_return(p_id uuid, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_r public.customer_returns%ROWTYPE;
  v_status text;
  v_left numeric(12,2);
BEGIN
  PERFORM public.assert_row_in_store('customer_returns', p_id);
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_actor AND u.store_id = v_store AND u.role = 'admin') THEN
    RAISE EXCEPTION 'Only the owner approves a return' USING ERRCODE = 'ST162';
  END IF;
  SELECT r.* INTO v_r FROM public.customer_returns r WHERE r.id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Return not found' USING ERRCODE = 'ST016';
  END IF;
  -- Lock order: the sale or order row first, then the return.
  IF v_r.source = 'counter_sale' THEN
    SELECT cs.status INTO v_status FROM public.counter_sales cs WHERE cs.id = v_r.sale_id FOR UPDATE;
    IF v_status <> 'posted' THEN
      RAISE EXCEPTION 'The sale is %; this return can only be rejected', v_status USING ERRCODE = 'ST164';
    END IF;
  ELSE
    SELECT o.status::text INTO v_status FROM public.orders o WHERE o.id = v_r.order_id FOR UPDATE;
  END IF;
  SELECT r.* INTO v_r FROM public.customer_returns r WHERE r.id = p_id FOR UPDATE;
  IF v_r.status <> 'needs_owner' THEN
    RAISE EXCEPTION 'Return % is not waiting for approval', v_r.return_number USING ERRCODE = 'ST163';
  END IF;
  -- The delivery fee was counted with every unit of the order back, waiting returns included. If one of those was
  -- rejected since, the order is no longer whole and the fee is not owed (design note s11 §3).
  IF v_r.fee_refund > 0 AND EXISTS (
    SELECT 1 FROM public.order_items oi
    WHERE oi.order_id = v_r.order_id
      AND oi.quantity
          - (SELECT COALESCE(sum(e.quantity), 0) FROM public.order_courier_events e
             WHERE e.item_id = oi.id AND e.kind = 'out')
          - (SELECT COALESCE(sum(rl.quantity), 0) FROM public.customer_return_lines rl
             JOIN public.customer_returns r ON r.id = rl.return_id
             WHERE rl.order_item_id = oi.id AND r.status IN ('posted', 'needs_owner')) > 0) THEN
    RAISE EXCEPTION 'Part of this order is no longer being returned, so the delivery fee is not owed; reject this return and record it again'
      USING ERRCODE = 'ST164';
  END IF;
  -- A transfer back waits too: what is left to give back is checked again now.
  IF v_r.source = 'order' AND NOT EXISTS (SELECT 1 FROM public.customer_return_lines l WHERE l.return_id = p_id) THEN
    SELECT COALESCE(sum(t.amount), 0) INTO v_left FROM public.order_transfers t
    WHERE t.order_id = v_r.order_id AND t.voided_at IS NULL;
    IF v_status NOT IN ('cancelled', 'refused_at_delivery') THEN
      v_left := v_left - (SELECT o.total_azn FROM public.orders o WHERE o.id = v_r.order_id);
    END IF;
    v_left := v_left - (
      SELECT COALESCE(sum(r.refund_total), 0) FROM public.customer_returns r
      WHERE r.order_id = v_r.order_id AND r.status = 'posted'
        AND (v_status IN ('cancelled', 'refused_at_delivery')
             OR NOT EXISTS (SELECT 1 FROM public.customer_return_lines l WHERE l.return_id = r.id)));
    IF v_r.refund_total > v_left THEN
      RAISE EXCEPTION 'The transfers on this order changed; less can be given back now' USING ERRCODE = 'ST168';
    END IF;
  END IF;
  UPDATE public.customer_returns
  SET status = 'posted', posted_at = now(), resolved_by = p_actor, resolved_at = now()
  WHERE id = p_id;
  PERFORM public.customer_return_post(p_id, p_actor);
  RETURN public.customer_return_json(p_id);
END;
$function$;
REVOKE ALL ON FUNCTION public.approve_customer_return(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_customer_return(uuid, uuid) TO service_role, store_api;

CREATE FUNCTION public.reject_customer_return(p_id uuid, p_reason text, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_status text;
BEGIN
  PERFORM public.assert_row_in_store('customer_returns', p_id);
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_actor AND u.store_id = v_store AND u.role = 'admin') THEN
    RAISE EXCEPTION 'Only the owner rejects a return' USING ERRCODE = 'ST162';
  END IF;
  IF COALESCE(char_length(btrim(p_reason)), 0) = 0 OR char_length(p_reason) > 500 THEN
    RAISE EXCEPTION 'A rejection needs a reason of at most 500 characters' USING ERRCODE = 'ST160';
  END IF;
  SELECT r.status INTO v_status FROM public.customer_returns r WHERE r.id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Return not found' USING ERRCODE = 'ST016';
  END IF;
  IF v_status <> 'needs_owner' THEN
    RAISE EXCEPTION 'This return is not waiting for approval' USING ERRCODE = 'ST163';
  END IF;
  UPDATE public.customer_returns
  SET status = 'rejected', resolved_by = p_actor, resolved_at = now(), reject_reason = btrim(p_reason)
  WHERE id = p_id;
  RETURN public.customer_return_json(p_id);
END;
$function$;
REVOKE ALL ON FUNCTION public.reject_customer_return(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reject_customer_return(uuid, text, uuid) TO service_role, store_api;
