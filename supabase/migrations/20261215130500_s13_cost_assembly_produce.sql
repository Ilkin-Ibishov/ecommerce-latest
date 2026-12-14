-- S13 gift boxes (design note §Cost): trg_cost_stock_movement gets one branch. An assembly_produce movement with
-- reference type 'assembly_confirm' brings prepared boxes in at the unit cost kept on that confirm row (the parts'
-- cost at that moment). Every other movement is costed as before. Started from the latest definition
-- (20261214110100_post_counter_sale_correction.sql chain, as in supabase/schema.snapshot.txt); only that branch is
-- new. Replaces a function only: the same on an empty database and on one with rows.
CREATE OR REPLACE FUNCTION public.trg_cost_stock_movement()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_vc public.variant_costs%ROWTYPE;
  v_d numeric(12,3) := NEW.quantity_delta;
  v_c numeric(12,4);
  v_avg numeric(12,4);
  v_basis numeric(12,3);
  v_qty numeric(12,3);
  v_unknown boolean;
  v_kind text;
  v_total numeric(12,2);
  v_orig_id uuid;
  v_orig_seq bigint;
  v_orig_qty numeric(12,3);
  v_orig_total numeric(12,2);
  v_kept numeric(12,4);
  v_ravg numeric(12,4);
  v_rbasis numeric(12,3);
  v_from_avg boolean := false;
BEGIN
  SELECT * INTO v_vc FROM public.variant_costs WHERE variant_id = NEW.variant_id FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.variant_costs (variant_id, store_id) VALUES (NEW.variant_id, NEW.store_id)
    ON CONFLICT (variant_id) DO NOTHING;
    SELECT * INTO v_vc FROM public.variant_costs WHERE variant_id = NEW.variant_id FOR UPDATE;
  END IF;
  v_avg := COALESCE(v_vc.avg_cost, v_vc.cost_price, 0);
  v_basis := v_vc.basis_qty;
  v_qty := v_vc.running_qty;
  v_unknown := v_vc.has_unknown_cost_basis;

  -- What kind of movement this is, and the unit cost it moves at.
  IF NEW.reference_type = 'goods_receipt_line' AND NEW.reason = 'goods_receipt' AND v_d > 0 THEN
    v_kind := 'in';
    v_c := COALESCE(public.receipt_line_landed_cost(NEW.reference_id::uuid), 0);
    v_total := public.receipt_line_landed_total(NEW.reference_id::uuid);
  ELSIF NEW.reference_type = 'goods_receipt_line' AND NEW.reason = 'return_to_supplier' AND v_d < 0 THEN
    -- A receipt cancel takes its units out at the cost they came in at, frozen on the receipt's own cost row.
    v_kind := 'remove';
    SELECT smc.movement_id, smc.seq, smc.unit_cost, smc.quantity_delta, smc.total_cost
      INTO v_orig_id, v_orig_seq, v_c, v_orig_qty, v_orig_total
    FROM public.stock_movements sm
    JOIN public.stock_movement_costs smc ON smc.movement_id = sm.id
    WHERE sm.reference_type = 'goods_receipt_line' AND sm.reference_id = NEW.reference_id
      AND sm.reason = 'goods_receipt' AND sm.variant_id = NEW.variant_id AND sm.quantity_delta > 0
    ORDER BY smc.seq DESC
    LIMIT 1;
    v_c := COALESCE(v_c, public.receipt_line_landed_cost(NEW.reference_id::uuid), v_avg);
    IF v_orig_qty = -v_d THEN
      v_total := v_orig_total;
    END IF;
  ELSIF NEW.reason = 'assembly_produce' AND NEW.reference_type = 'assembly_confirm' AND v_d > 0 THEN
    -- S13: prepared gift boxes come in at the cost their parts went out at, kept on the confirm row.
    v_kind := 'in';
    SELECT ac.unit_cost INTO v_c FROM public.assembly_confirms ac WHERE ac.id = NEW.reference_id::uuid;
    v_c := COALESCE(v_c, 0);
    v_unknown := false;
  ELSIF v_d > 0 AND NEW.correlation_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM public.stock_movement_costs WHERE movement_id = NEW.correlation_id) THEN
    v_kind := 'in';
    SELECT unit_cost INTO v_c FROM public.stock_movement_costs WHERE movement_id = NEW.correlation_id;
  ELSIF NEW.reason = 'opening_balance' THEN
    -- An opening cost of 0 without the "pulsuz" tick is no cost: the units come in at the average, guarded below.
    v_from_avg := v_d > 0 AND COALESCE(v_vc.opening_cost, 0) = 0 AND NOT COALESCE(v_vc.cost_is_free, false);
    v_c := CASE WHEN v_from_avg THEN v_avg ELSE COALESCE(v_vc.opening_cost, v_avg) END;
    v_kind := CASE WHEN v_d > 0 THEN 'in' ELSE 'out' END;
    IF v_vc.opening_cost IS NOT NULL THEN
      v_unknown := false;
    END IF;
  ELSIF NEW.reason = 'customer_return' AND NEW.reference_type = 'order' AND v_d > 0 THEN
    v_kind := 'in';
    SELECT oic.unit_cost INTO v_c
    FROM public.order_items oi
    JOIN public.order_item_costs oic ON oic.item_id = oi.id
    WHERE oi.order_id::text = NEW.reference_id AND oi.variant_id = NEW.variant_id AND oic.unit_cost IS NOT NULL
    LIMIT 1;
    v_c := COALESCE(v_c, v_avg);
  ELSIF v_d > 0 THEN
    v_kind := 'in';
    v_c := v_avg;
    v_from_avg := true;
  ELSE
    v_kind := 'out';
    v_c := v_avg;
    -- A sale goes out at the cost its line kept when it was rung up, so the line and its movement agree even when
    -- the owner approves the sale later.
    IF NEW.reason = 'counter_sale' AND NEW.transaction_id IS NOT NULL AND NEW.correlation_id IS NULL THEN
      SELECT cslc.unit_cost INTO v_kept
      FROM public.counter_sale_lines csl
      JOIN public.counter_sale_line_costs cslc ON cslc.sale_id = csl.sale_id AND cslc.line_no = csl.line_no
      WHERE csl.sale_id = NEW.transaction_id AND csl.variant_id = NEW.variant_id AND cslc.unit_cost IS NOT NULL
      LIMIT 1;
    ELSIF NEW.reason = 'online_sale' AND NEW.reference_type = 'order' THEN
      SELECT oic.unit_cost INTO v_kept
      FROM public.order_items oi
      JOIN public.order_item_costs oic ON oic.item_id = oi.id
      WHERE oi.order_id::text = NEW.reference_id AND oi.variant_id = NEW.variant_id AND oic.unit_cost IS NOT NULL
      LIMIT 1;
    END IF;
    v_c := COALESCE(v_kept, v_avg);
  END IF;

  -- #321, rules §3: stock that comes in at the running average (an adjustment, a count up, an import, an opening
  -- balance with no opening cost) needs a cost. An average of 0 is a cost only with the "pulsuz" tick.
  IF v_from_avg AND v_c = 0 AND NOT COALESCE(v_vc.cost_is_free, false)
     AND EXISTS (SELECT 1 FROM public.product_variants pv WHERE pv.id = NEW.variant_id AND pv.track_stock) THEN
    RAISE EXCEPTION 'Variant % has no cost: enter its opening cost before stock comes in', NEW.variant_id
      USING ERRCODE = 'ST060';
  END IF;

  IF v_kind = 'in' THEN
    IF v_qty < 0 THEN
      -- Units sold below zero already left at the old average; the average restarts here.
      v_avg := v_c;
      v_basis := GREATEST(v_qty + v_d, 0);
    ELSIF v_basis <= 0 THEN
      v_avg := v_c;
      v_basis := v_d;
    ELSE
      v_avg := round((v_basis * v_avg + v_d * v_c) / (v_basis + v_d), 4);
      v_basis := v_basis + v_d;
    END IF;
  ELSIF v_kind = 'remove' THEN
    -- A cancel leaves the average the item would have had without that receipt (receipt_cancel_average): never
    -- outside the prices paid, whatever came in or was sold since. Earlier cost rows are not rewritten.
    SELECT a.avg_cost, a.basis_qty INTO v_ravg, v_rbasis
    FROM public.receipt_cancel_average(
      NEW.variant_id,
      COALESCE(NEW.correlation_id, (SELECT sm.transaction_id FROM public.stock_movements sm WHERE sm.id = v_orig_id))
    ) a;
    v_avg := COALESCE(v_ravg, v_avg);
    v_basis := LEAST(COALESCE(v_rbasis, GREATEST(v_basis + v_d, 0)), GREATEST(v_qty + v_d, 0));
  ELSE
    v_basis := GREATEST(v_basis + v_d, 0);
  END IF;
  v_qty := v_qty + v_d;
  IF v_basis = 0 AND v_qty > 0 AND v_kind <> 'in' THEN
    v_unknown := true;
  END IF;

  INSERT INTO public.stock_movement_costs (
    movement_id, variant_id, store_id, posting_date, created_at, quantity_delta, unit_cost, total_cost,
    running_quantity, running_cost_basis_qty, running_avg_cost, has_unknown_cost_basis, computed_at
  ) VALUES (
    NEW.id, NEW.variant_id, NEW.store_id, NEW.posting_date, NEW.created_at, v_d, v_c,
    COALESCE(v_total, round(abs(v_d) * v_c, 2)),
    v_qty, v_basis, v_avg, v_unknown, now()
  );

  PERFORM set_config('inventory.cost_write', 'on', true);
  UPDATE public.variant_costs
  SET avg_cost = v_avg,
      cost_price = round(v_avg, 2),
      basis_qty = v_basis,
      running_qty = v_qty,
      has_unknown_cost_basis = v_unknown,
      updated_at = now()
  WHERE variant_id = NEW.variant_id;
  PERFORM set_config('inventory.cost_write', 'off', true);
  RETURN NULL;
END;
$function$;
