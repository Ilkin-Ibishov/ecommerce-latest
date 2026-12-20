-- #539 F3 (rbac-v1.md §9.3, §10.2, §4.3, Appendix B rows 2, 21, 36, 37, 49; S29, S41, S43): returns check
-- permissions. Recording, previewing and exchanging need orders.manage or counter.manage (RB001 instead of ST162
-- for the role). A return is posted at once only for a holder of refunds.approve, otherwise it waits (needs_owner);
-- the preview says so (waits_for_owner). Without refunds.approve an exchange settles only the actor's own return
-- with their own new sale (ST016 / ST181 as before). Approve and reject need refunds.approve.
-- Each body is copied from its latest definition (named per function); only the role checks change. Signatures,
-- SECURITY DEFINER/INVOKER, search_path and grants are unchanged (CREATE OR REPLACE keeps grants). A pure refusal is
-- now RB001 (403 missing_permission, from require_permission); outcome branches keep their codes. Every function that
-- checks a permission carries COMMENT 'perm:<expr>' (registry RPC_PERMISSIONS, §9.1). No rows change, so this applies
-- to an empty database and to one with data.
-- Rollback: supabase/rollbacks/20261221110400_rbac_return_functions.down.sql

-- create_customer_return: source 20261216110300_s11_return_functions.sql.
CREATE OR REPLACE FUNCTION public.create_customer_return(p_payload jsonb, p_request_key text, p_payload_hash text, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_direct boolean;
  v_existing public.customer_returns%ROWTYPE;
  v_plan jsonb;
  v_id uuid := pg_catalog.gen_random_uuid();
  v_number bigint;
  v_note text := NULLIF(btrim(COALESCE(p_payload->>'note', '')), '');
BEGIN
  PERFORM public.require_permission(p_actor, ARRAY['orders.manage', 'counter.manage']);
  v_direct := public.has_permission(p_actor, 'refunds.approve');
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
      CASE WHEN v_direct THEN 'posted' ELSE 'needs_owner' END,
      (v_plan->>'refund_total')::numeric, (v_plan->>'fee_refund')::numeric, v_plan->>'order_method', v_note,
      p_request_key, p_payload_hash, p_actor, CASE WHEN v_direct THEN now() END);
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
  IF v_direct THEN
    PERFORM public.customer_return_post(v_id, p_actor);
  END IF;
  RETURN public.customer_return_json(v_id) || jsonb_build_object('replayed', false);
END;
$function$;
COMMENT ON FUNCTION public.create_customer_return(jsonb, text, text, uuid) IS 'perm:orders.manage|counter.manage';

-- preview_customer_return: source 20261216110300_s11_return_functions.sql.
CREATE OR REPLACE FUNCTION public.preview_customer_return(p_payload jsonb, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_direct boolean;
BEGIN
  PERFORM public.require_permission(p_actor, ARRAY['orders.manage', 'counter.manage']);
  v_direct := public.has_permission(p_actor, 'refunds.approve');
  RETURN public.customer_return_plan(p_payload, p_actor, false)
    || jsonb_build_object('waits_for_owner', NOT v_direct);
END;
$function$;
COMMENT ON FUNCTION public.preview_customer_return(jsonb, uuid) IS 'perm:orders.manage|counter.manage';

-- post_return_by_exchange: source 20261216130200_exchange_without_approval.sql.
CREATE OR REPLACE FUNCTION public.post_return_by_exchange(p_return uuid, p_sale_number bigint, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_all boolean;
  v_r public.customer_returns%ROWTYPE;
  v_old public.counter_sales%ROWTYPE;
  v_new public.counter_sales%ROWTYPE;
  v_need record;
  v_paid numeric(12,2);
BEGIN
  PERFORM public.assert_row_in_store('customer_returns', p_return);
  PERFORM public.require_permission(p_actor, ARRAY['orders.manage', 'counter.manage']);
  v_all := public.has_permission(p_actor, 'refunds.approve');
  SELECT r.* INTO v_r FROM public.customer_returns r WHERE r.id = p_return;
  IF NOT FOUND OR (NOT v_all AND v_r.created_by <> p_actor) THEN
    RAISE EXCEPTION 'Return not found' USING ERRCODE = 'ST016';
  END IF;
  IF v_r.source <> 'counter_sale' THEN
    RAISE EXCEPTION 'Only a till return is settled by a new till sale' USING ERRCODE = 'ST180';
  END IF;
  -- Lock order as in approve_customer_return: the sale rows first (by id), then the return.
  PERFORM 1 FROM public.counter_sales cs
  WHERE cs.id IN (v_r.sale_id, (SELECT x.id FROM public.counter_sales x
                                WHERE x.store_id = v_store AND x.sale_number = p_sale_number))
  ORDER BY cs.id
  FOR UPDATE;
  SELECT cs.* INTO v_old FROM public.counter_sales cs WHERE cs.id = v_r.sale_id;
  SELECT cs.* INTO v_new FROM public.counter_sales cs WHERE cs.store_id = v_store AND cs.sale_number = p_sale_number;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sale % not found', p_sale_number USING ERRCODE = 'ST180';
  END IF;
  SELECT r.* INTO v_r FROM public.customer_returns r WHERE r.id = p_return FOR UPDATE;
  IF v_r.status <> 'needs_owner' THEN
    RAISE EXCEPTION 'Return % is not waiting for approval', v_r.return_number USING ERRCODE = 'ST163';
  END IF;
  IF v_old.status <> 'posted' THEN
    RAISE EXCEPTION 'The returned sale is %; this return can only be rejected', v_old.status USING ERRCODE = 'ST164';
  END IF;
  IF v_new.id = v_old.id OR v_new.status <> 'posted' OR v_new.created_at < v_r.created_at
     OR (NOT v_all AND v_new.cashier_id <> p_actor) THEN
    RAISE EXCEPTION 'The exchange needs a posted sale rung up after the return%',
      CASE WHEN NOT v_all THEN ' by the same seller' ELSE '' END USING ERRCODE = 'ST181';
  END IF;
  IF EXISTS (SELECT 1 FROM public.customer_returns r WHERE r.exchange_sale_id = v_new.id)
     OR EXISTS (SELECT 1 FROM public.customer_returns r WHERE r.sale_id = v_new.id AND r.status <> 'rejected') THEN
    RAISE EXCEPTION 'Sale % already settled an exchange or has a return', v_new.sale_number USING ERRCODE = 'ST181';
  END IF;
  FOR v_need IN SELECT s.method, s.amount FROM public.counter_return_split(v_old.id, v_r.refund_total) s LOOP
    SELECT COALESCE(sum(p.amount), 0) INTO v_paid
    FROM public.counter_sale_payments p WHERE p.sale_id = v_new.id AND p.method = v_need.method;
    IF v_paid < v_need.amount
       OR (v_need.method = 'debt' AND v_new.customer_id IS DISTINCT FROM v_old.customer_id) THEN
      RAISE EXCEPTION 'Money would go out: the new sale must take at least % AZN by %', v_need.amount,
        v_need.method || CASE WHEN v_need.method = 'debt' THEN ' for the same customer' ELSE '' END
        USING ERRCODE = 'ST182';
    END IF;
  END LOOP;
  UPDATE public.customer_returns
  SET status = 'posted', posted_at = now(), resolved_by = p_actor, resolved_at = now(), exchange_sale_id = v_new.id
  WHERE id = p_return;
  PERFORM public.customer_return_post(p_return, p_actor);
  RETURN public.customer_return_json(p_return) || jsonb_build_object('exchange_sale_number', v_new.sale_number);
END;
$function$;
COMMENT ON FUNCTION public.post_return_by_exchange(uuid, bigint, uuid) IS 'perm:orders.manage|counter.manage';

-- approve_customer_return: source 20261216110300_s11_return_functions.sql.
CREATE OR REPLACE FUNCTION public.approve_customer_return(p_id uuid, p_actor uuid)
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
  PERFORM public.require_permission(p_actor, ARRAY['refunds.approve']);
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
COMMENT ON FUNCTION public.approve_customer_return(uuid, uuid) IS 'perm:refunds.approve';

-- reject_customer_return: source 20261216110300_s11_return_functions.sql.
CREATE OR REPLACE FUNCTION public.reject_customer_return(p_id uuid, p_reason text, p_actor uuid)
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
  PERFORM public.require_permission(p_actor, ARRAY['refunds.approve']);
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
COMMENT ON FUNCTION public.reject_customer_return(uuid, text, uuid) IS 'perm:refunds.approve';
