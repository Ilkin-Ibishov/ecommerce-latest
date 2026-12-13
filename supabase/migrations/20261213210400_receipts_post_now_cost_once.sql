-- S3: receipts and their cancels post now (no back-dating, rules §3) and no longer rebuild cost history;
-- the movement cost trigger costs each line once. A short cancel names every short item.
-- Function bodies are re-created whole, with only the cost-replay calls removed.

CREATE OR REPLACE FUNCTION public.post_goods_receipt(p_receipt_id uuid, p_actor_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_receipt record;
  v_tx_id uuid := gen_random_uuid();
BEGIN
  -- Stock audit AR-18: the receipt must belong to the caller's store.
  PERFORM public.assert_row_in_store('goods_receipts', p_receipt_id);
  IF p_actor_id IS NULL THEN
    RAISE EXCEPTION 'Actor ID is required to attribute movements' USING ERRCODE = 'ST007';
  END IF;

  SELECT * INTO v_receipt
  FROM public.goods_receipts
  WHERE id = p_receipt_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Receipt not found: %', p_receipt_id USING ERRCODE = 'P0002';
  END IF;

  IF v_receipt.status <> 'draft' THEN
    RAISE EXCEPTION 'Receipt % is already % and cannot be posted', p_receipt_id, v_receipt.status
      USING ERRCODE = 'ST003';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.goods_receipt_lines WHERE receipt_id = p_receipt_id) THEN
    RAISE EXCEPTION 'Cannot post receipt %: no line items exist', p_receipt_id USING ERRCODE = 'ST004';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.goods_receipt_lines grl
    LEFT JOIN public.goods_receipt_line_costs grlc ON grlc.line_id = grl.id
    WHERE grl.receipt_id = p_receipt_id AND (grlc.unit_cost IS NULL OR grlc.unit_cost < 0)
  ) THEN
    RAISE EXCEPTION 'Cannot post receipt %: every line must carry a non-negative unit cost', p_receipt_id
      USING ERRCODE = 'ST005';
  END IF;

  -- S3: no stock document is dated in the past; the receipt posts now and its cost is computed now.
  INSERT INTO public.stock_movements (
    variant_id,
    quantity_delta,
    reason,
    reference_type,
    reference_id,
    actor_id,
    note,
    posting_date,
    transaction_id
  )
  SELECT
    grl.variant_id,
    grl.quantity,
    'goods_receipt'::stock_movement_reason,
    'goods_receipt_line',
    grl.id::text,
    p_actor_id,
    COALESCE(v_receipt.note, 'Goods receipt ' || v_receipt.receipt_number),
    now(),
    v_tx_id
  FROM public.goods_receipt_lines grl
  WHERE grl.receipt_id = p_receipt_id
  ORDER BY grl.sort_order ASC, grl.id ASC;


  UPDATE public.goods_receipts
  SET status = 'posted',
      transaction_id = v_tx_id,
      posted_by = p_actor_id,
      posted_at = now(),
      posting_date = now(),
      updated_at = now()
  WHERE id = p_receipt_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reverse_goods_receipt(p_receipt_id uuid, p_actor_id uuid, p_reason text DEFAULT 'Clerical error correction'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_receipt record;
  v_rev_tx_id uuid := gen_random_uuid();
  v_short text;
BEGIN
  -- Stock audit AR-18: the receipt must belong to the caller's store.
  PERFORM public.assert_row_in_store('goods_receipts', p_receipt_id);
  IF p_actor_id IS NULL THEN
    RAISE EXCEPTION 'Actor ID is required to attribute movements' USING ERRCODE = 'ST007';
  END IF;

  SELECT * INTO v_receipt
  FROM public.goods_receipts
  WHERE id = p_receipt_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Receipt not found: %', p_receipt_id USING ERRCODE = 'P0002';
  END IF;

  IF v_receipt.status <> 'posted' THEN
    RAISE EXCEPTION 'Only posted receipts can be reversed; receipt is %', v_receipt.status
      USING ERRCODE = 'ST006';
  END IF;

  -- S3 / rules §3: refuse while any item is short, and name every short item at once.
  SELECT string_agg(
           format('%s (SKU: %s): %s on hand, %s received', s.variant_id, COALESCE(s.sku, 'N/A'), s.on_hand, s.received_qty),
           '; ' ORDER BY s.sku, s.variant_id)
  INTO v_short
  FROM (
    SELECT sm.variant_id, pv.sku, SUM(sm.quantity_delta) AS received_qty, pv.on_hand
    FROM public.stock_movements sm
    JOIN public.product_variants pv ON pv.id = sm.variant_id
    WHERE sm.transaction_id = v_receipt.transaction_id
    GROUP BY sm.variant_id, pv.sku, pv.on_hand
  ) s
  WHERE s.on_hand < s.received_qty;
  IF v_short IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot reverse receipt %: short items: %', v_receipt.receipt_number, v_short
      USING ERRCODE = 'ST008';
  END IF;

  -- S3 / rules §3 (Ilkin 2026-12-13, Cin7 rule): once any unit of an item on the receipt has gone out after it
  -- (a sale, write-off or count), the receipt is not cancelled; a wrong price is fixed with a cost correction.
  -- Two kinds of out do not count: another receipt's cancel (goods back to the supplier, not sold), and an out
  -- that was undone in full later, such as a voided till sale (its return row points to it by correlation_id).
  SELECT string_agg(format('%s (SKU: %s)', m.variant_id, COALESCE(m.sku, 'N/A')), '; ' ORDER BY m.sku, m.variant_id)
  INTO v_short
  FROM (
    SELECT DISTINCT rin.variant_id, pv.sku
    FROM (
      SELECT smc.variant_id, min(smc.seq) AS first_seq
      FROM public.stock_movement_costs smc
      JOIN public.stock_movements sm ON sm.id = smc.movement_id
      WHERE sm.transaction_id = v_receipt.transaction_id AND smc.quantity_delta > 0
      GROUP BY smc.variant_id
    ) rin
    JOIN public.product_variants pv ON pv.id = rin.variant_id
    JOIN public.stock_movement_costs later ON later.variant_id = rin.variant_id
      AND later.seq > rin.first_seq AND later.quantity_delta < 0
    JOIN public.stock_movements lm ON lm.id = later.movement_id
    WHERE NOT (lm.reason = 'return_to_supplier' AND lm.reference_type = 'goods_receipt_line')
      AND NOT EXISTS (
        SELECT 1 FROM public.stock_movements undo
        WHERE undo.correlation_id = lm.id AND undo.variant_id = lm.variant_id
          AND undo.quantity_delta = -lm.quantity_delta
      )
  ) m;
  IF v_short IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot reverse receipt %: goods already went out for: %. Correct the cost instead',
      v_receipt.receipt_number, v_short USING ERRCODE = 'ST063';
  END IF;

  INSERT INTO public.stock_movements (
    variant_id,
    quantity_delta,
    reason,
    reference_type,
    reference_id,
    actor_id,
    note,
    posting_date,
    transaction_id,
    correlation_id
  )
  SELECT
    sm.variant_id,
    -sm.quantity_delta,
    'return_to_supplier'::stock_movement_reason,
    'goods_receipt_line',
    sm.reference_id,
    p_actor_id,
    'Reversal of receipt ' || v_receipt.receipt_number || ': ' || p_reason,
    now(),
    v_rev_tx_id,
    sm.transaction_id
  FROM public.stock_movements sm
  WHERE sm.transaction_id = v_receipt.transaction_id;


  UPDATE public.goods_receipts
  SET status = 'reversed',
      updated_at = now()
  WHERE id = p_receipt_id;
END;
$function$;
