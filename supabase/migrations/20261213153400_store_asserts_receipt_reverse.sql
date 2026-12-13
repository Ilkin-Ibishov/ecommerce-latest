-- Stock audit 2026-12-13, AR-18: SECURITY DEFINER stock functions read rows by id with no store check. Writes already
-- fail on the store write guard and the composite foreign keys, but the read came first: a call with another store's
-- id could lock that store's variant and return its stock level in the error text. Each function now starts with
-- assert_row_in_store / assert_rows_in_store (20261207210100), which refuse a row of another store (42501) when
-- the caller is store_api or service_role with a store header, and do nothing for other callers.
-- Bodies, SECURITY DEFINER, search_path and owners are copied from pg_get_functiondef after 20261213152000; only the
-- assert lines at the top of each body are new. Grants stay as they are. No data changes, so it applies the same way
-- to an empty database and to one with rows.

CREATE OR REPLACE FUNCTION public.reverse_goods_receipt(p_receipt_id uuid, p_actor_id uuid, p_reason text DEFAULT 'Clerical error correction'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_receipt record;
  v_rev_tx_id uuid := gen_random_uuid();
  v_var record;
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

  FOR v_var IN (
    SELECT
      sm.variant_id,
      pv.sku,
      SUM(sm.quantity_delta) AS received_qty,
      pv.on_hand
    FROM public.stock_movements sm
    JOIN public.product_variants pv ON pv.id = sm.variant_id
    WHERE sm.transaction_id = v_receipt.transaction_id
    GROUP BY sm.variant_id, pv.sku, pv.on_hand
  ) LOOP
    IF v_var.on_hand < v_var.received_qty THEN
      RAISE EXCEPTION 'Cannot reverse receipt %: variant % (SKU: %) has % units already consumed (% on hand, % received)',
        v_receipt.receipt_number,
        v_var.variant_id,
        COALESCE(v_var.sku, 'N/A'),
        (v_var.received_qty - v_var.on_hand),
        v_var.on_hand,
        v_var.received_qty
        USING ERRCODE = 'ST008';
    END IF;
  END LOOP;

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
    v_receipt.posting_date,
    v_rev_tx_id,
    sm.transaction_id
  FROM public.stock_movements sm
  WHERE sm.transaction_id = v_receipt.transaction_id;

  FOR v_var IN (
    SELECT DISTINCT variant_id
    FROM public.stock_movements
    WHERE transaction_id = v_receipt.transaction_id
  ) LOOP
    PERFORM public.recompute_variant_cost(v_var.variant_id, v_receipt.posting_date);
  END LOOP;

  UPDATE public.goods_receipts
  SET status = 'reversed',
      updated_at = now()
  WHERE id = p_receipt_id;
END;
$function$;

-- rebuild_on_hand and recompute_variant_cost rewrite stock and cost for any variant id. No route calls them; the
-- posting functions call them as their owner. They stay with service_role for platform repair only.
REVOKE EXECUTE ON FUNCTION public.rebuild_on_hand(uuid) FROM store_api;
REVOKE EXECUTE ON FUNCTION public.recompute_variant_cost(uuid, timestamp with time zone) FROM store_api;
