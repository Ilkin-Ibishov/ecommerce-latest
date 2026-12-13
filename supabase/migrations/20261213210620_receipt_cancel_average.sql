-- S3: the average a receipt cancel leaves behind.
-- A cancel leaves the average the item would have had if the receipt had never come in: start from the cost row just
-- before the receipt's first row for the item, then go through every later row again, leaving out the receipt's own
-- rows and other receipts cancelled since. Goods in mix in at their own cost, goods out lower the quantity, an owner's
-- correction sets the average from its moment. The result always lies between prices that were really paid, so a
-- receipt with two lines of one item no longer moves the average outside them. reverse_goods_receipt refuses a cancel
-- once goods went out after the receipt (rules §3, ST063), so the out-row branch is only a safe fallback.
-- Called once per cancelled line by trg_cost_stock_movement; it reads and never rewrites cost rows.

CREATE FUNCTION public.receipt_cancel_average(
  p_variant_id uuid,
  p_receipt_tx uuid,
  OUT avg_cost numeric(12,4),
  OUT basis_qty numeric(12,3)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_first bigint;
  v_start_ts timestamptz;
  v_qty numeric(12,3);
  r record;
BEGIN
  SELECT min(smc.seq) INTO v_first
  FROM public.stock_movement_costs smc
  JOIN public.stock_movements sm ON sm.id = smc.movement_id
  WHERE smc.variant_id = p_variant_id AND sm.transaction_id = p_receipt_tx AND smc.quantity_delta > 0;
  IF v_first IS NULL THEN
    RETURN;
  END IF;

  SELECT prev.running_avg_cost, prev.running_cost_basis_qty, prev.running_quantity, prev.computed_at
    INTO avg_cost, basis_qty, v_qty, v_start_ts
  FROM public.stock_movement_costs prev
  WHERE prev.variant_id = p_variant_id AND prev.seq < v_first
  ORDER BY prev.seq DESC
  LIMIT 1;
  IF NOT FOUND THEN
    SELECT vc.opening_cost INTO avg_cost FROM public.variant_costs vc WHERE vc.variant_id = p_variant_id;
    basis_qty := 0;
    v_qty := 0;
    v_start_ts := '-infinity';
  END IF;

  FOR r IN
    SELECT 1 AS k, smc.computed_at AS ts, smc.seq, smc.quantity_delta AS d, smc.unit_cost AS c, NULL::numeric AS new_cost
    FROM public.stock_movement_costs smc
    JOIN public.stock_movements sm ON sm.id = smc.movement_id
    WHERE smc.variant_id = p_variant_id
      AND smc.seq >= v_first
      -- the receipt itself and the cancel rows already written for it
      AND sm.transaction_id IS DISTINCT FROM p_receipt_tx
      AND NOT (sm.reason = 'return_to_supplier' AND sm.correlation_id = p_receipt_tx)
      -- another receipt that came in since and was cancelled since: both its rows
      AND NOT (sm.reason = 'goods_receipt' AND EXISTS (
        SELECT 1 FROM public.stock_movements x
        WHERE x.reason = 'return_to_supplier' AND x.correlation_id = sm.transaction_id))
      AND NOT (sm.reason = 'return_to_supplier' AND EXISTS (
        SELECT 1 FROM public.stock_movement_costs y
        JOIN public.stock_movements ym ON ym.id = y.movement_id
        WHERE ym.transaction_id = sm.correlation_id AND y.variant_id = p_variant_id AND y.seq >= v_first))
    UNION ALL
    SELECT 0, c.created_at, NULL, NULL, NULL, c.new_cost
    FROM public.variant_cost_corrections c
    WHERE c.variant_id = p_variant_id AND c.created_at > v_start_ts
    ORDER BY 2, 1, 3
  LOOP
    IF r.k = 0 THEN
      avg_cost := r.new_cost;
    ELSIF r.d > 0 THEN
      IF v_qty < 0 THEN
        avg_cost := r.c;
        basis_qty := GREATEST(v_qty + r.d, 0);
      ELSIF basis_qty <= 0 OR avg_cost IS NULL THEN
        avg_cost := r.c;
        basis_qty := r.d;
      ELSE
        avg_cost := round((basis_qty * avg_cost + r.d * r.c) / (basis_qty + r.d), 4);
        basis_qty := basis_qty + r.d;
      END IF;
      v_qty := v_qty + r.d;
    ELSE
      basis_qty := GREATEST(basis_qty + r.d, 0);
      v_qty := v_qty + r.d;
    END IF;
  END LOOP;
END;
$function$;

COMMENT ON FUNCTION public.receipt_cancel_average(uuid, uuid) IS
  'S3: the average a receipt cancel leaves, as if the receipt had never come in. Reads cost rows, rewrites none.';

REVOKE ALL ON FUNCTION public.receipt_cancel_average(uuid, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.receipt_cancel_average(uuid, uuid) TO service_role;
