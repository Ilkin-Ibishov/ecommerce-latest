-- S4 WP4 (AC 24): post_goods_receipt follows the S4 lock order. It locked only the receipt and then inserted
-- its movements in the receipt's line order, so the on-hand trigger locked the variants in that order. A till
-- sale, a stocktake or a receipt cancel locks them by id, so two such calls on the same two items could
-- deadlock. The receipt now locks its variants by id before the first movement and inserts by variant id
-- (line order kept within an item, so the cost engine sees the same sequence per item). Body otherwise as
-- in 20261213210400_receipts_post_now_cost_once.sql.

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

  -- S4 lock order (lock 2): the receipt's variants by id before the first movement, so a receipt and a till
  -- sale or a stocktake of the same items cannot lock them in opposite orders (40P01).
  PERFORM 1 FROM public.product_variants pv
  WHERE pv.id IN (SELECT grl.variant_id FROM public.goods_receipt_lines grl WHERE grl.receipt_id = p_receipt_id)
  ORDER BY pv.id
  FOR UPDATE;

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
  ORDER BY grl.variant_id, grl.sort_order ASC, grl.id ASC;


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
