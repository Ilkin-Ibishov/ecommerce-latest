-- S11 returns (design note s11-returns §4): what the new-return screen shows about a till sale (found by its receipt
-- number) or an order: its lines, how many of each can still come back and what they were paid, its earlier returns,
-- and for an order how much transfer can go back with no goods. Read only.
--   customer_return_source('counter_sale', sale_number, null) or customer_return_source('order', null, order_id)
-- Names come from the product's az title, then en, then the SKU. Function only: the same on an empty database and on
-- one with rows.

CREATE FUNCTION public.customer_return_source(
  p_source text, p_sale_number bigint DEFAULT NULL, p_order_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_sale public.counter_sales%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_paid numeric(12,2);
  v_back numeric(12,2);
  v_back_noline numeric(12,2);
  v_returns jsonb;
BEGIN
  IF p_source = 'counter_sale' THEN
    SELECT cs.* INTO v_sale FROM public.counter_sales cs
    WHERE cs.store_id = v_store AND cs.sale_number = p_sale_number;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'No sale with receipt number %', p_sale_number USING ERRCODE = 'ST016';
    END IF;
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', r.id, 'return_number', r.return_number, 'status', r.status,
      'refund_total', r.refund_total, 'created_at', r.created_at) ORDER BY r.return_number), '[]'::jsonb)
    INTO v_returns FROM public.customer_returns r WHERE r.sale_id = v_sale.id;
    RETURN jsonb_build_object(
      'source', 'counter_sale', 'sale_id', v_sale.id, 'sale_number', v_sale.sale_number, 'status', v_sale.status,
      'sold_on', (COALESCE(v_sale.resolved_at, v_sale.posting_date) AT TIME ZONE 'Asia/Baku')::date,
      'customer_name', (SELECT c.name FROM public.counter_customers c WHERE c.id = v_sale.customer_id),
      'payments', COALESCE((SELECT jsonb_agg(jsonb_build_object('method', p.method, 'amount', p.amount) ORDER BY p.method)
        FROM public.counter_sale_payments p WHERE p.sale_id = v_sale.id), '[]'::jsonb),
      'lines', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'line_no', l.line_no, 'variant_id', l.variant_id, 'sku', pv.sku,
          'title', COALESCE(
            (SELECT t.title FROM public.product_translations t WHERE t.product_id = pv.product_id AND t.lang_code = 'az'),
            (SELECT t.title FROM public.product_translations t WHERE t.product_id = pv.product_id AND t.lang_code = 'en'),
            pv.sku),
          'is_box', p.kind = 'bundle', 'track_stock', pv.track_stock,
          'quantity', l.quantity, 'net_line_total', l.net_line_total,
          'returned', (SELECT COALESCE(sum(rl.quantity), 0) FROM public.customer_return_lines rl
                       JOIN public.customer_returns r ON r.id = rl.return_id
                       WHERE r.sale_id = v_sale.id AND r.status IN ('posted', 'needs_owner') AND rl.line_no = l.line_no))
          ORDER BY l.line_no)
        FROM public.counter_sale_lines l
        JOIN public.product_variants pv ON pv.id = l.variant_id
        JOIN public.products p ON p.id = pv.product_id
        WHERE l.sale_id = v_sale.id), '[]'::jsonb),
      'returns', v_returns);
  ELSIF p_source = 'order' THEN
    SELECT o.* INTO v_order FROM public.orders o WHERE o.store_id = v_store AND o.id = p_order_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Order not found' USING ERRCODE = 'ST016';
    END IF;
    SELECT COALESCE(sum(t.amount), 0) INTO v_paid
    FROM public.order_transfers t WHERE t.order_id = v_order.id AND t.voided_at IS NULL;
    SELECT COALESCE(sum(r.refund_total), 0),
           COALESCE(sum(r.refund_total) FILTER (
             WHERE NOT EXISTS (SELECT 1 FROM public.customer_return_lines l WHERE l.return_id = r.id)), 0)
    INTO v_back, v_back_noline
    FROM public.customer_returns r WHERE r.order_id = v_order.id AND r.status IN ('posted', 'needs_owner');
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', r.id, 'return_number', r.return_number, 'status', r.status,
      'refund_total', r.refund_total, 'created_at', r.created_at) ORDER BY r.return_number), '[]'::jsonb)
    INTO v_returns FROM public.customer_returns r WHERE r.order_id = v_order.id;
    RETURN jsonb_build_object(
      'source', 'order', 'order_id', v_order.id, 'status', v_order.status, 'total', v_order.total_azn,
      'delivery_fee', v_order.delivery_fee_azn, 'paid_by_transfer', v_paid,
      'delivered_on', (SELECT (max(h.changed_at) AT TIME ZONE 'Asia/Baku')::date FROM public.order_status_history h
                       WHERE h.order_id = v_order.id AND h.new_status = 'delivered'),
      -- What a transfer back with no goods may give (rules §4): all that was paid for a cancelled or refused order,
      -- what was paid above the total otherwise.
      'transfer_refundable', GREATEST(CASE
        WHEN v_order.status IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status)
          THEN v_paid - v_back
        ELSE v_paid - v_order.total_azn - v_back_noline END, 0),
      'lines', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'order_item_id', oi.id, 'variant_id', oi.variant_id, 'sku', oi.sku_snapshot,
          'title', COALESCE(oi.product_title_snapshot, oi.sku_snapshot),
          'quantity', oi.quantity,
          'delivered', oi.quantity - (SELECT COALESCE(sum(e.quantity), 0) FROM public.order_courier_events e
                                      WHERE e.item_id = oi.id AND e.kind = 'out'),
          'paid_total', pt.paid_total,
          'returned', (SELECT COALESCE(sum(rl.quantity), 0) FROM public.customer_return_lines rl
                       JOIN public.customer_returns r ON r.id = rl.return_id
                       WHERE rl.order_item_id = oi.id AND r.status IN ('posted', 'needs_owner')))
          ORDER BY oi.id)
        FROM public.order_items oi
        JOIN public.order_item_paid_totals(v_order.id) pt ON pt.item_id = oi.id
        WHERE oi.order_id = v_order.id), '[]'::jsonb),
      'returns', v_returns);
  END IF;
  RAISE EXCEPTION 'A return source is a till sale or an order' USING ERRCODE = 'ST160';
END;
$function$;
REVOKE ALL ON FUNCTION public.customer_return_source(text, bigint, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_return_source(text, bigint, uuid) TO service_role, store_api;
