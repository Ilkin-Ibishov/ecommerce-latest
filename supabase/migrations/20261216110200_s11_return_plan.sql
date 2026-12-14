-- S11 returns (design note s11-returns §2, rules §5, §4, §11): what a return would be, worked out in one place so
-- the screen's preview and the posting agree.
--   counter_return_split(sale, total)   how a till refund goes back (AC 5): the debt leg first, never more than the
--                                       sale's debt leg left nor the customer's balance; then card, card_to_card and
--                                       cash, each at most what it paid less what posted returns gave back; the rest
--                                       (debt already repaid, a hold deposit) in cash.
--   order_item_paid_totals(order)       what each order line was paid: the line total less its share of the order's
--                                       coupon discount, spread over the non-box lines by line total, rounded to the
--                                       qəpik half up, the last line taking what is left (rules §5, §11).
--   customer_return_plan(payload, actor, lock)
--                                       checks a return and works out its lines, refunds per line (cumulative
--                                       rounding: units returned before + k, so a whole line refunds its total),
--                                       delivery fee and refund split. With lock it locks the sale or order row
--                                       first (lock order: the sale or order, then variants, then the debt lock).
-- Internal: only the S11 functions call them, no client role executes them. Functions only: the same on an empty
-- database and on one with rows.

CREATE FUNCTION public.counter_return_split(p_sale uuid, p_total numeric)
RETURNS TABLE (method text, amount numeric)
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $function$
DECLARE
  v_rem numeric(12,2) := p_total;
  v_customer uuid;
  v_leg numeric(12,2);
  v_prior numeric(12,2);
  v_balance numeric(12,2);
  v_take numeric(12,2);
  v_cash_extra numeric(12,2) := 0;
  v_m text;
BEGIN
  SELECT cs.customer_id INTO v_customer FROM public.counter_sales cs WHERE cs.id = p_sale;
  FOREACH v_m IN ARRAY ARRAY['debt', 'card', 'card_to_card', 'cash'] LOOP
    SELECT COALESCE(sum(p.amount), 0) INTO v_leg
    FROM public.counter_sale_payments p WHERE p.sale_id = p_sale AND p.method = v_m;
    SELECT COALESCE(sum(rf.amount), 0) INTO v_prior
    FROM public.customer_return_refunds rf
    JOIN public.customer_returns r ON r.id = rf.return_id
    WHERE r.sale_id = p_sale AND r.status = 'posted' AND rf.method = v_m;
    v_take := LEAST(v_rem, GREATEST(v_leg - v_prior, 0));
    IF v_m = 'debt' AND v_take > 0 THEN
      -- Rules §5: only the debt still owed is lowered; what the customer already repaid goes back as money.
      IF v_customer IS NULL THEN
        v_take := 0;
      ELSE
        SELECT d.balance INTO v_balance
        FROM public.counter_customer_debts(public.default_store_id(), v_customer) d;
        v_take := LEAST(v_take, GREATEST(COALESCE(v_balance, 0), 0));
      END IF;
    END IF;
    IF v_take > 0 THEN
      method := v_m;
      amount := v_take;
      IF v_m = 'cash' THEN
        v_cash_extra := v_take;
      ELSE
        RETURN NEXT;
      END IF;
      v_rem := v_rem - v_take;
    END IF;
  END LOOP;
  IF v_cash_extra + v_rem > 0 THEN
    method := 'cash';
    amount := v_cash_extra + v_rem;
    RETURN NEXT;
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.counter_return_split(uuid, numeric) FROM PUBLIC, anon, authenticated, store_api;

CREATE FUNCTION public.order_item_paid_totals(p_order uuid)
RETURNS TABLE (item_id uuid, paid_total numeric)
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  WITH items AS (
    SELECT oi.id, oi.line_total,
      NOT EXISTS (
        SELECT 1 FROM public.products p
        WHERE p.id = COALESCE(oi.product_id, (SELECT pv.product_id FROM public.product_variants pv
                                              WHERE pv.id = oi.variant_id))
          AND p.kind = 'bundle') AS eligible
    FROM public.order_items oi WHERE oi.order_id = p_order
  ), d AS (
    SELECT LEAST(o.discount_azn, COALESCE((SELECT sum(i.line_total) FROM items i WHERE i.eligible), 0)) AS disc
    FROM public.orders o WHERE o.id = p_order
  ), ranked AS (
    SELECT i.id, i.line_total, i.eligible,
      row_number() OVER (ORDER BY i.line_total DESC, i.id) AS rn,
      count(*) OVER () AS n,
      sum(i.line_total) OVER () AS base
    FROM items i WHERE i.eligible AND i.line_total > 0
  ), shares AS (
    SELECT r.id,
      CASE WHEN r.rn < r.n THEN round((SELECT d.disc FROM d) * r.line_total / r.base, 2) END AS share,
      r.rn, r.n
    FROM ranked r
  ), last_share AS (
    SELECT (SELECT d.disc FROM d) - COALESCE(sum(s.share) FILTER (WHERE s.rn < s.n), 0) AS share FROM shares s
  )
  SELECT i.id,
    (i.line_total - COALESCE(
      CASE WHEN s.rn = s.n THEN (SELECT ls.share FROM last_share ls) ELSE s.share END, 0))::numeric(12,2)
  FROM items i
  LEFT JOIN shares s ON s.id = i.id
$function$;
REVOKE ALL ON FUNCTION public.order_item_paid_totals(uuid) FROM PUBLIC, anon, authenticated, store_api;

CREATE FUNCTION public.customer_return_plan(p_payload jsonb, p_actor uuid, p_lock boolean)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_source text := p_payload->>'source';
  v_lines jsonb := COALESCE(p_payload->'lines', '[]'::jsonb);
  v_sale public.counter_sales%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_today date := (now() AT TIME ZONE 'Asia/Baku')::date;
  v_day date;
  v_out jsonb := '[]'::jsonb;
  v_l jsonb;
  v_reason text;
  v_qty integer;
  v_line_qty integer;
  v_line_total numeric(12,2);
  v_before integer;
  v_refund numeric(12,2);
  v_variant uuid;
  v_ref_no integer;
  v_item uuid;
  v_total numeric(12,2) := 0;
  v_fee numeric(10,2) := 0;
  v_method text;
  v_transfer numeric;
  v_refundable numeric(12,2);
  v_paid numeric(12,2);
  v_box boolean;
  v_refunds jsonb;
BEGIN
  IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR v_source IS NULL
     OR v_source NOT IN ('counter_sale', 'order') OR jsonb_typeof(v_lines) <> 'array' THEN
    RAISE EXCEPTION 'A return names a till sale or an order and its lines' USING ERRCODE = 'ST160';
  END IF;
  IF p_payload ? 'note' AND jsonb_typeof(p_payload->'note') = 'string'
     AND char_length(p_payload->>'note') > 500 THEN
    RAISE EXCEPTION 'A return note is at most 500 characters' USING ERRCODE = 'ST160';
  END IF;
  -- Every line once, a whole positive quantity and a known reason.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_lines) e
    WHERE jsonb_typeof(e) <> 'object'
       OR jsonb_typeof(e->'quantity') IS DISTINCT FROM 'number'
       OR (e->>'quantity')::numeric <> trunc((e->>'quantity')::numeric)
       OR (e->>'quantity')::numeric < 1 OR (e->>'quantity')::numeric > 100000
       OR COALESCE(e->>'reason', '') NOT IN ('change_of_mind', 'faulty', 'damaged'))
  THEN
    RAISE EXCEPTION 'Each return line needs a whole quantity above 0 and a reason' USING ERRCODE = 'ST160';
  END IF;

  IF v_source = 'counter_sale' THEN
    IF jsonb_array_length(v_lines) = 0 OR NULLIF(p_payload->>'sale_id', '') IS NULL
       OR (p_payload->>'sale_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR p_payload ? 'transfer_amount' OR p_payload ? 'method'
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_lines) e
                  WHERE jsonb_typeof(e->'line_no') IS DISTINCT FROM 'number' OR e ? 'order_item_id')
       OR (SELECT count(DISTINCT e->>'line_no') <> count(*) FROM jsonb_array_elements(v_lines) e) THEN
      RAISE EXCEPTION 'A till return needs the sale and each of its lines once' USING ERRCODE = 'ST160';
    END IF;
    PERFORM public.assert_row_in_store('counter_sales', (p_payload->>'sale_id')::uuid);
    IF p_lock THEN
      SELECT cs.* INTO v_sale FROM public.counter_sales cs WHERE cs.id = (p_payload->>'sale_id')::uuid AND cs.store_id = public.default_store_id() FOR UPDATE;
    ELSE
      SELECT cs.* INTO v_sale FROM public.counter_sales cs WHERE cs.id = (p_payload->>'sale_id')::uuid AND cs.store_id = public.default_store_id();
    END IF;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Counter sale not found' USING ERRCODE = 'ST016';
    END IF;
    IF v_sale.status <> 'posted' THEN
      RAISE EXCEPTION 'Counter sale % is %; only a posted sale takes a return', v_sale.sale_number, v_sale.status
        USING ERRCODE = 'ST164';
    END IF;
    v_day := (COALESCE(v_sale.resolved_at, v_sale.posting_date) AT TIME ZONE 'Asia/Baku')::date;
    FOR v_l IN SELECT e FROM jsonb_array_elements(v_lines) e ORDER BY (e->>'line_no')::numeric LOOP
      v_ref_no := (v_l->>'line_no')::integer;
      v_qty := (v_l->>'quantity')::integer;
      v_reason := v_l->>'reason';
      SELECT l.quantity, l.net_line_total, l.variant_id INTO v_line_qty, v_line_total, v_variant
      FROM public.counter_sale_lines l WHERE l.sale_id = v_sale.id AND l.line_no = v_ref_no;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Sale % has no line %', v_sale.sale_number, v_ref_no USING ERRCODE = 'ST160';
      END IF;
      SELECT COALESCE(sum(rl.quantity), 0) INTO v_before
      FROM public.customer_return_lines rl
      JOIN public.customer_returns r ON r.id = rl.return_id
      WHERE r.sale_id = v_sale.id AND r.status IN ('posted', 'needs_owner') AND rl.line_no = v_ref_no;
      v_out := v_out || jsonb_build_object('line_no', v_ref_no, 'variant_id', v_variant, 'quantity', v_qty,
        'reason', v_reason, 'sold', v_line_qty, 'returned_before', v_before, 'line_total', v_line_total);
    END LOOP;
  ELSE
    IF NULLIF(p_payload->>'order_id', '') IS NULL
       OR (p_payload->>'order_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_lines) e
                  WHERE COALESCE(e->>'order_item_id', '')
                        !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' OR e ? 'line_no')
       OR (SELECT count(DISTINCT e->>'order_item_id') <> count(*) FROM jsonb_array_elements(v_lines) e) THEN
      RAISE EXCEPTION 'An order return needs the order and each of its items once' USING ERRCODE = 'ST160';
    END IF;
    PERFORM public.assert_row_in_store('orders', (p_payload->>'order_id')::uuid);
    IF p_lock THEN
      SELECT o.* INTO v_order FROM public.orders o WHERE o.id = (p_payload->>'order_id')::uuid AND o.store_id = public.default_store_id() FOR UPDATE;
    ELSE
      SELECT o.* INTO v_order FROM public.orders o WHERE o.id = (p_payload->>'order_id')::uuid AND o.store_id = public.default_store_id();
    END IF;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Order not found' USING ERRCODE = 'ST016';
    END IF;
    SELECT COALESCE(sum(t.amount), 0) INTO v_paid
    FROM public.order_transfers t WHERE t.order_id = v_order.id AND t.voided_at IS NULL;

    IF jsonb_array_length(v_lines) = 0 THEN
      -- A transfer back with no goods (rules §4): a cancelled or refused prepaid order, or transfers above the total.
      IF jsonb_typeof(p_payload->'transfer_amount') IS DISTINCT FROM 'number' THEN
        RAISE EXCEPTION 'A transfer back needs an amount' USING ERRCODE = 'ST160';
      END IF;
      v_transfer := (p_payload->>'transfer_amount')::numeric;
      IF v_transfer <= 0 OR v_transfer <> round(v_transfer, 2)
         OR COALESCE(p_payload->>'method', 'card_to_card') <> 'card_to_card' THEN
        RAISE EXCEPTION 'A transfer back is a positive amount in qəpik, by card to card' USING ERRCODE = 'ST160';
      END IF;
      IF v_order.status IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status) THEN
        SELECT v_paid - COALESCE(sum(r.refund_total), 0) INTO v_refundable
        FROM public.customer_returns r
        WHERE r.order_id = v_order.id AND r.status IN ('posted', 'needs_owner');
      ELSE
        SELECT v_paid - v_order.total_azn - COALESCE(sum(r.refund_total), 0) INTO v_refundable
        FROM public.customer_returns r
        WHERE r.order_id = v_order.id AND r.status IN ('posted', 'needs_owner')
          AND NOT EXISTS (SELECT 1 FROM public.customer_return_lines rl WHERE rl.return_id = r.id);
      END IF;
      IF v_transfer > GREATEST(COALESCE(v_refundable, 0), 0) THEN
        RAISE EXCEPTION 'At most % can be transferred back', GREATEST(COALESCE(v_refundable, 0), 0)
          USING ERRCODE = 'ST168';
      END IF;
      RETURN jsonb_build_object('source', 'order', 'order_id', v_order.id, 'lines', '[]'::jsonb,
        'refund_total', v_transfer, 'fee_refund', 0, 'order_method', 'card_to_card',
        'refunds', jsonb_build_array(jsonb_build_object('method', 'card_to_card', 'amount', v_transfer)));
    END IF;

    IF p_payload ? 'transfer_amount' THEN
      RAISE EXCEPTION 'A return of goods takes no transfer amount' USING ERRCODE = 'ST160';
    END IF;
    v_method := p_payload->>'method';
    IF v_method IS NULL OR v_method NOT IN ('cash', 'card_to_card') THEN
      RAISE EXCEPTION 'An order refund is in cash at the shop or by card to card' USING ERRCODE = 'ST160';
    END IF;
    IF v_order.status <> 'delivered'::public.order_status THEN
      RAISE EXCEPTION 'Order is %; only a delivered order takes goods back', v_order.status USING ERRCODE = 'ST164';
    END IF;
    SELECT (max(h.changed_at) AT TIME ZONE 'Asia/Baku')::date INTO v_day
    FROM public.order_status_history h WHERE h.order_id = v_order.id AND h.new_status = 'delivered';
    v_day := COALESCE(v_day, (v_order.updated_at AT TIME ZONE 'Asia/Baku')::date);
    FOR v_l IN SELECT e FROM jsonb_array_elements(v_lines) e ORDER BY e->>'order_item_id' LOOP
      v_item := (v_l->>'order_item_id')::uuid;
      v_qty := (v_l->>'quantity')::integer;
      v_reason := v_l->>'reason';
      SELECT oi.quantity, pt.paid_total, oi.variant_id INTO v_line_qty, v_line_total, v_variant
      FROM public.order_items oi
      JOIN public.order_item_paid_totals(v_order.id) pt ON pt.item_id = oi.id
      WHERE oi.id = v_item AND oi.order_id = v_order.id;
      IF NOT FOUND OR v_variant IS NULL THEN
        RAISE EXCEPTION 'The order has no such item' USING ERRCODE = 'ST160';
      END IF;
      -- Units the courier brought back (refused at the door) never reached the customer.
      SELECT COALESCE(sum(e.quantity), 0) INTO v_before
      FROM public.order_courier_events e WHERE e.item_id = v_item AND e.kind = 'out';
      v_line_qty := v_line_qty - v_before;
      SELECT COALESCE(sum(rl.quantity), 0) INTO v_before
      FROM public.customer_return_lines rl
      JOIN public.customer_returns r ON r.id = rl.return_id
      WHERE rl.order_item_id = v_item AND r.status IN ('posted', 'needs_owner');
      v_out := v_out || jsonb_build_object('order_item_id', v_item, 'variant_id', v_variant, 'quantity', v_qty,
        'reason', v_reason, 'sold', v_line_qty, 'returned_before', v_before, 'line_total',
        -- the refund base is the paid share of the units delivered
        CASE WHEN v_line_qty + (SELECT COALESCE(sum(e.quantity), 0) FROM public.order_courier_events e
                                 WHERE e.item_id = v_item AND e.kind = 'out') = 0 THEN 0
             ELSE round(v_line_total * v_line_qty /
                        (v_line_qty + (SELECT COALESCE(sum(e.quantity), 0) FROM public.order_courier_events e
                                       WHERE e.item_id = v_item AND e.kind = 'out')), 2) END);
    END LOOP;
  END IF;

  -- Common checks per line: quantity left, the 14 days, a gift box's parts list; then the line's refund.
  FOR v_l IN SELECT e FROM jsonb_array_elements(v_out) e LOOP
    v_qty := (v_l->>'quantity')::integer;
    v_before := (v_l->>'returned_before')::integer;
    v_line_qty := (v_l->>'sold')::integer;
    v_line_total := (v_l->>'line_total')::numeric;
    v_reason := v_l->>'reason';
    IF v_qty > v_line_qty - v_before THEN
      RAISE EXCEPTION 'Only % of this line can still be returned', GREATEST(v_line_qty - v_before, 0)
        USING ERRCODE = 'ST166';
    END IF;
    IF v_reason IN ('change_of_mind', 'damaged') AND v_today - v_day > 14 THEN
      RAISE EXCEPTION 'Change of mind and damaged returns are taken within 14 days of the sale' USING ERRCODE = 'ST165';
    END IF;
    SELECT EXISTS (
      SELECT 1 FROM public.product_variants pv JOIN public.products p ON p.id = pv.product_id
      WHERE pv.id = (v_l->>'variant_id')::uuid AND p.kind = 'bundle') INTO v_box;
    -- Rules §11: a box goes back to box stock only with the parts it was sold with.
    IF v_box AND v_reason = 'change_of_mind' AND EXISTS (
      WITH sold AS (
        SELECT slp.variant_id, slp.quantity FROM public.sale_line_parts slp
        WHERE (v_source = 'counter_sale' AND slp.sale_id = v_sale.id AND slp.line_no = (v_l->>'line_no')::integer)
           OR (v_source = 'order' AND slp.order_item_id = (v_l->>'order_item_id')::uuid)
      ), now_parts AS (
        SELECT bp.variant_id, bp.quantity FROM public.bundle_parts bp
        JOIN public.product_variants pv ON pv.product_id = bp.box_product_id
        WHERE pv.id = (v_l->>'variant_id')::uuid
      )
      SELECT 1 WHERE EXISTS (SELECT 1 FROM sold)
        AND (EXISTS (SELECT s.variant_id, s.quantity FROM sold s EXCEPT SELECT n.variant_id, n.quantity FROM now_parts n)
          OR EXISTS (SELECT n.variant_id, n.quantity FROM now_parts n EXCEPT SELECT s.variant_id, s.quantity FROM sold s))
    ) THEN
      RAISE EXCEPTION 'This gift box''s parts changed since the sale; it cannot go back to box stock'
        USING ERRCODE = 'ST167';
    END IF;
    v_refund := CASE WHEN v_line_qty = 0 THEN 0 ELSE
      round(v_line_total * (v_before + v_qty) / v_line_qty, 2) - round(v_line_total * v_before / v_line_qty, 2) END;
    v_total := v_total + v_refund;
    v_l := (v_l - 'sold' - 'returned_before' - 'line_total') || jsonb_build_object('refund_amount', v_refund);
    v_refunds := COALESCE(v_refunds, '[]'::jsonb) || v_l;
  END LOOP;
  v_out := COALESCE(v_refunds, '[]'::jsonb);

  IF v_source = 'counter_sale' THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('method', s.method, 'amount', s.amount)), '[]'::jsonb)
    INTO v_refunds FROM public.counter_return_split(v_sale.id, v_total) s;
    RETURN jsonb_build_object('source', 'counter_sale', 'sale_id', v_sale.id, 'sale_number', v_sale.sale_number,
      'lines', v_out, 'refund_total', v_total, 'fee_refund', 0, 'refunds', v_refunds);
  END IF;

  -- Rules §5: the delivery fee comes back only with the whole order (every delivered unit returned, this return in).
  IF NOT EXISTS (
    SELECT 1 FROM public.order_items oi
    WHERE oi.order_id = v_order.id
      AND oi.quantity
          - (SELECT COALESCE(sum(e.quantity), 0) FROM public.order_courier_events e
             WHERE e.item_id = oi.id AND e.kind = 'out')
          - (SELECT COALESCE(sum(rl.quantity), 0) FROM public.customer_return_lines rl
             JOIN public.customer_returns r ON r.id = rl.return_id
             WHERE rl.order_item_id = oi.id AND r.status IN ('posted', 'needs_owner'))
          - COALESCE((SELECT (e->>'quantity')::integer FROM jsonb_array_elements(v_out) e
                      WHERE (e->>'order_item_id')::uuid = oi.id), 0) > 0
  ) THEN
    v_fee := COALESCE(v_order.delivery_fee_azn, 0);
  END IF;
  v_total := v_total + v_fee;
  RETURN jsonb_build_object('source', 'order', 'order_id', v_order.id, 'lines', v_out, 'refund_total', v_total,
    'fee_refund', v_fee, 'order_method', v_method,
    'refunds', CASE WHEN v_total > 0
                 THEN jsonb_build_array(jsonb_build_object('method', v_method, 'amount', v_total))
                 ELSE '[]'::jsonb END);
END;
$function$;
REVOKE ALL ON FUNCTION public.customer_return_plan(jsonb, uuid, boolean) FROM PUBLIC, anon, authenticated, store_api;
