-- #539 F3 (docs/design-notes/rbac-v1.md §9.3, Appendix B row 30; S43): lock_courier_line takes the permission the
-- action needs (p_permission text) instead of p_owner_only boolean. Marking units not returned needs money.manage,
-- waiving what a courier owes money.out (RB001 instead of ST076); receiving units checks no key in the database, as
-- before (the API route needs orders.manage). lock_courier_line is internal (no client EXECUTE), so its signature
-- changes: DROP and CREATE in this one transaction, then the three callers are re-created from their latest
-- definitions (named per function) with only the call changed. No rows change, so this applies to an empty database
-- and to one with data.
-- Rollback: supabase/rollbacks/20261221110700_rbac_courier_unit_functions.down.sql

-- lock_courier_line: source 20261217100100_s16_rpc_store_asserts.sql.
DROP FUNCTION public.lock_courier_line(uuid, uuid, boolean);
CREATE FUNCTION public.lock_courier_line(p_item_id uuid, p_actor_id uuid, p_permission text, OUT order_id uuid, OUT store_id uuid, OUT variant_id uuid, OUT line_quantity integer, OUT line_total numeric, OUT outstanding integer, OUT owed numeric)
 RETURNS record
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM public.assert_row_in_store('users', p_actor_id);
  IF p_actor_id IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('order_items', p_item_id);
  IF p_permission IS NOT NULL THEN
    PERFORM public.require_permission(p_actor_id, ARRAY[p_permission]);
  END IF;

  SELECT oi.order_id INTO order_id FROM public.order_items AS oi WHERE oi.id = p_item_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order line not found: %', p_item_id USING ERRCODE = 'ST050';
  END IF;
  PERFORM 1 FROM public.orders AS o WHERE o.id = lock_courier_line.order_id FOR UPDATE;

  SELECT l.variant_id, l.quantity, l.line_total INTO variant_id, line_quantity, line_total
  FROM public.order_item_variants(lock_courier_line.order_id) AS l
  WHERE l.item_id = p_item_id;
  SELECT b.store_id, COALESCE(b.outstanding_quantity, 0), COALESCE(b.owed_amount, 0)
    INTO store_id, outstanding, owed
  FROM public.order_courier_balances AS b
  WHERE b.item_id = p_item_id;
  IF store_id IS NULL THEN
    SELECT oi.store_id INTO store_id FROM public.order_items AS oi WHERE oi.id = p_item_id;
    outstanding := 0;
    owed := 0;
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.lock_courier_line(uuid, uuid, text) FROM PUBLIC, anon, authenticated, store_api, service_role;

-- mark_courier_units_not_returned: source 20261214140100_courier_not_returned_cumulative_amount.sql.
CREATE OR REPLACE FUNCTION public.mark_courier_units_not_returned(p_item_id uuid, p_quantity integer, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_line record;
  v_units_before integer;
  v_owed_before numeric(12,2);
BEGIN
  IF p_quantity IS NULL OR p_quantity < 1 THEN
    RAISE EXCEPTION 'Quantity must be a whole number of at least 1' USING ERRCODE = 'ST018';
  END IF;
  SELECT * INTO v_line FROM public.lock_courier_line(p_item_id, p_actor_id, 'money.manage');
  IF p_quantity > v_line.outstanding THEN
    RAISE EXCEPTION 'Only % unit(s) of this line are with the courier', v_line.outstanding USING ERRCODE = 'ST072';
  END IF;

  SELECT COALESCE(sum(e.quantity), 0), COALESCE(sum(e.amount), 0) INTO v_units_before, v_owed_before
  FROM public.order_courier_events AS e
  WHERE e.item_id = p_item_id AND e.kind = 'not_returned';

  INSERT INTO public.order_courier_events (store_id, order_id, item_id, kind, quantity, amount, actor_id)
  VALUES (v_line.store_id, v_line.order_id, p_item_id, 'not_returned', p_quantity,
    GREATEST(round(v_line.line_total * (v_units_before + p_quantity) / v_line.line_quantity, 2) - v_owed_before, 0),
    p_actor_id);

  RETURN public.courier_line_balance(p_item_id);
END;
$function$;
COMMENT ON FUNCTION public.mark_courier_units_not_returned(uuid, integer, uuid) IS 'perm:money.manage';

-- waive_courier_owed: source 20261214100600_courier_unit_actions.sql.
CREATE OR REPLACE FUNCTION public.waive_courier_owed(p_item_id uuid, p_note text, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_line record;
BEGIN
  SELECT * INTO v_line FROM public.lock_courier_line(p_item_id, p_actor_id, 'money.out');
  IF p_note IS NULL OR btrim(p_note) = '' THEN
    RAISE EXCEPTION 'A note is required to waive what the courier owes' USING ERRCODE = 'ST073';
  END IF;
  IF v_line.owed <= 0 THEN
    RAISE EXCEPTION 'Nothing is owed on this line' USING ERRCODE = 'ST074';
  END IF;

  INSERT INTO public.order_courier_events (store_id, order_id, item_id, kind, amount, note, actor_id)
  VALUES (v_line.store_id, v_line.order_id, p_item_id, 'waived', v_line.owed, btrim(p_note), p_actor_id);

  RETURN public.courier_line_balance(p_item_id);
END;
$function$;
COMMENT ON FUNCTION public.waive_courier_owed(uuid, text, uuid) IS 'perm:money.out';

-- receive_courier_units: source 20261214100600_courier_unit_actions.sql.
CREATE OR REPLACE FUNCTION public.receive_courier_units(p_item_id uuid, p_quantity integer, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_line record;
  v_movement uuid;
BEGIN
  IF p_quantity IS NULL OR p_quantity < 1 THEN
    RAISE EXCEPTION 'Quantity must be a whole number of at least 1' USING ERRCODE = 'ST018';
  END IF;
  SELECT * INTO v_line FROM public.lock_courier_line(p_item_id, p_actor_id, NULL);
  IF p_quantity > v_line.outstanding THEN
    RAISE EXCEPTION 'Only % unit(s) of this line are with the courier', v_line.outstanding USING ERRCODE = 'ST072';
  END IF;

  PERFORM 1 FROM public.product_variants AS pv WHERE pv.id = v_line.variant_id FOR UPDATE;
  INSERT INTO public.stock_movements (
    store_id, variant_id, quantity_delta, reason, reference_type, reference_id, actor_id, note
  ) VALUES (
    v_line.store_id, v_line.variant_id, p_quantity, 'customer_return', 'order', v_line.order_id::text, p_actor_id,
    'Received from courier'
  ) RETURNING id INTO v_movement;

  INSERT INTO public.order_courier_events (store_id, order_id, item_id, kind, quantity, movement_id, actor_id)
  VALUES (v_line.store_id, v_line.order_id, p_item_id, 'received', p_quantity, v_movement, p_actor_id);

  RETURN public.courier_line_balance(p_item_id);
END;
$function$;
