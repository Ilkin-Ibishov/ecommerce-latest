-- S3 open items 15 and 16 (docs/archive/audits/s3-freeze-cost-notes.md), S4 lock order (design note, AC 24).
-- 15: reverse_goods_receipt had no owner check in the database; the route checked the role. It now refuses an actor
--     who is not the owner of the receipt's store (ST076 owner_only, as the S4 courier actions, 20261214100600).
-- 16: it read on hand and the later outs without locking the variants, so a till sale of the same goods committing
--     meanwhile was not seen: the cancel could go through after goods were sold (Cin7 rule, rules §3). It now follows
--     the S4 lock order: 1. the receipt row FOR UPDATE (as before), 2. its variants by id FOR UPDATE before any check
--     or movement, 3. cost rows (the movement cost trigger). Movements are inserted ORDER BY variant_id.
-- Body copied from pg_get_functiondef after 20261213210400 (unchanged since); only the owner check, the variant lock
-- and the insert order are new. Signature, SECURITY DEFINER, search_path and grants unchanged. No data changes:
-- applies the same way to an empty database and to one with rows.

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

  -- S3 open item 15: cancelling a confirmed receipt is owner only (rules §3); the API route checks it too.
  IF NOT EXISTS (
    SELECT 1 FROM public.users AS u
    WHERE u.id = p_actor_id AND u.role = 'admin' AND u.store_id IS NOT DISTINCT FROM v_receipt.store_id
  ) THEN
    RAISE EXCEPTION 'Only the owner can cancel a confirmed receipt' USING ERRCODE = 'ST076';
  END IF;

  IF v_receipt.status <> 'posted' THEN
    RAISE EXCEPTION 'Only posted receipts can be reversed; receipt is %', v_receipt.status
      USING ERRCODE = 'ST006';
  END IF;

  -- S4 lock order, step 2 (S3 open item 16): lock every variant of the receipt by id before reading on hand and the
  -- outs, so a till sale of the same goods either commits first (and the Cin7 check below sees its out) or waits
  -- until the cancel is done.
  PERFORM 1 FROM public.product_variants pv
  WHERE pv.id IN (SELECT sm.variant_id FROM public.stock_movements sm WHERE sm.transaction_id = v_receipt.transaction_id)
  ORDER BY pv.id
  FOR UPDATE;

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
  WHERE sm.transaction_id = v_receipt.transaction_id
  ORDER BY sm.variant_id, sm.id;


  UPDATE public.goods_receipts
  SET status = 'reversed',
      updated_at = now()
  WHERE id = p_receipt_id;
END;
$function$;
