-- S3: every stock movement gets its cost once, when it is inserted, from the variant's running state.
-- No writer rebuilds history any more: a cost row is append-only.

-- Unit cost of a receipt line with its share of the receipt's extra costs, spread by line value
-- (by quantity when every line is free).
CREATE FUNCTION public.receipt_line_landed_cost(p_line_id uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT round(
    grlc.unit_cost + CASE
      WHEN COALESCE(grc.additional_costs, 0) = 0 THEN 0
      WHEN tot.value > 0 THEN grc.additional_costs * grlc.unit_cost / tot.value
      ELSE grc.additional_costs / NULLIF(tot.qty, 0)
    END, 4)
  FROM public.goods_receipt_lines grl
  JOIN public.goods_receipt_line_costs grlc ON grlc.line_id = grl.id
  LEFT JOIN public.goods_receipt_costs grc ON grc.receipt_id = grl.receipt_id
  CROSS JOIN LATERAL (
    SELECT sum(l2.quantity * c2.unit_cost) AS value, sum(l2.quantity) AS qty
    FROM public.goods_receipt_lines l2
    JOIN public.goods_receipt_line_costs c2 ON c2.line_id = l2.id
    WHERE l2.receipt_id = grl.receipt_id
  ) tot
  WHERE grl.id = p_line_id;
$function$;

REVOKE ALL ON FUNCTION public.receipt_line_landed_cost(uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.receipt_line_landed_cost(uuid) TO service_role;

CREATE FUNCTION public.trg_cost_stock_movement()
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
  v_orig_id uuid;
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
  ELSIF NEW.reference_type = 'goods_receipt_line' AND NEW.reason = 'return_to_supplier' AND v_d < 0 THEN
    v_kind := 'remove';
    v_c := COALESCE(public.receipt_line_landed_cost(NEW.reference_id::uuid), v_avg);
  ELSIF v_d > 0 AND NEW.correlation_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM public.stock_movement_costs WHERE movement_id = NEW.correlation_id) THEN
    v_kind := 'in';
    SELECT unit_cost INTO v_c FROM public.stock_movement_costs WHERE movement_id = NEW.correlation_id;
  ELSIF NEW.reason = 'opening_balance' THEN
    v_c := COALESCE(v_vc.opening_cost, v_avg);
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
  ELSE
    v_kind := 'out';
    v_c := v_avg;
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
    IF v_basis + v_d > 0 THEN
      v_avg := GREATEST(round((v_basis * v_avg + v_d * v_c) / (v_basis + v_d), 4), 0);
    ELSE
      -- Nothing else is left: go back to the average before the receipt being cancelled.
      SELECT sm.id INTO v_orig_id
      FROM public.stock_movements sm
      WHERE sm.reference_type = 'goods_receipt_line' AND sm.reference_id = NEW.reference_id
        AND sm.reason = 'goods_receipt' AND sm.variant_id = NEW.variant_id
      LIMIT 1;
      SELECT prev.running_avg_cost INTO v_avg
      FROM public.stock_movement_costs orig
      JOIN public.stock_movement_costs prev
        ON prev.variant_id = orig.variant_id
       AND (prev.posting_date, prev.created_at, prev.movement_id) < (orig.posting_date, orig.created_at, orig.movement_id)
      WHERE orig.movement_id = v_orig_id
      ORDER BY prev.posting_date DESC, prev.created_at DESC, prev.movement_id DESC
      LIMIT 1;
      v_avg := COALESCE(v_avg, v_vc.opening_cost, v_vc.avg_cost, v_vc.cost_price, 0);
    END IF;
    v_basis := GREATEST(v_basis + v_d, 0);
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
    NEW.id, NEW.variant_id, NEW.store_id, NEW.posting_date, NEW.created_at, v_d, v_c, round(abs(v_d) * v_c, 2),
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

REVOKE ALL ON FUNCTION public.trg_cost_stock_movement() FROM PUBLIC, anon, authenticated, store_api;

CREATE TRIGGER stock_movements_cost_after_insert
AFTER INSERT ON public.stock_movements
FOR EACH ROW EXECUTE FUNCTION public.trg_cost_stock_movement();

-- A cost row is written once. Only the repair tool recompute_variant_cost may replay one.
CREATE FUNCTION public.trg_stock_movement_costs_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF current_setting('inventory.allow_cost_replay', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'stock_movement_costs rows are written once and never changed' USING ERRCODE = 'ST062';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER trg_stock_movement_costs_append_only
BEFORE UPDATE OR DELETE ON public.stock_movement_costs
FOR EACH ROW EXECUTE FUNCTION public.trg_stock_movement_costs_append_only();
