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

-- Total cost of a receipt line with its share of the extra costs, rounded so that the receipt's lines add up to
-- the cent: each line takes the rounded running total through it minus the rounded running total before it.
CREATE FUNCTION public.receipt_line_landed_total(p_line_id uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH r AS (
    SELECT grl.receipt_id FROM public.goods_receipt_lines grl WHERE grl.id = p_line_id
  ), lines AS (
    SELECT l2.id, l2.sort_order, l2.quantity AS qty, l2.quantity * c2.unit_cost AS val
    FROM public.goods_receipt_lines l2
    JOIN public.goods_receipt_line_costs c2 ON c2.line_id = l2.id
    WHERE l2.receipt_id = (SELECT receipt_id FROM r)
  ), tot AS (
    SELECT sum(val) AS value, sum(qty) AS qty FROM lines
  ), exact AS (
    SELECT lines.id, lines.sort_order,
           lines.val + CASE
             WHEN COALESCE(grc.additional_costs, 0) = 0 THEN 0
             WHEN tot.value > 0 THEN grc.additional_costs * lines.val / tot.value
             ELSE grc.additional_costs * lines.qty / NULLIF(tot.qty, 0)
           END AS landed
    FROM lines CROSS JOIN tot
    LEFT JOIN public.goods_receipt_costs grc ON grc.receipt_id = (SELECT receipt_id FROM r)
  ), cum AS (
    SELECT id, landed,
           sum(landed) OVER (ORDER BY sort_order, id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS upto
    FROM exact
  )
  SELECT round(upto, 2) - round(upto - landed, 2) FROM cum WHERE id = p_line_id;
$function$;

REVOKE ALL ON FUNCTION public.receipt_line_landed_total(uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.receipt_line_landed_total(uuid) TO service_role;

-- Insert order of cost rows. Every running figure is computed in this order, so "before" and "since" a movement
-- are read from it (timestamps repeat inside one transaction).
-- Rows already there are numbered in the order the cost replay computed them.
ALTER TABLE public.stock_movement_costs ADD COLUMN seq bigint;
UPDATE public.stock_movement_costs smc SET seq = o.n
FROM (
  SELECT movement_id, row_number() OVER (ORDER BY posting_date, created_at, movement_id) AS n
  FROM public.stock_movement_costs
) o
WHERE o.movement_id = smc.movement_id;
ALTER TABLE public.stock_movement_costs ALTER COLUMN seq SET NOT NULL;
ALTER TABLE public.stock_movement_costs ALTER COLUMN seq ADD GENERATED ALWAYS AS IDENTITY;
SELECT setval(pg_get_serial_sequence('public.stock_movement_costs', 'seq'),
  COALESCE((SELECT max(seq) FROM public.stock_movement_costs), 0) + 1, false);
CREATE INDEX idx_stock_movement_costs_variant_seq ON public.stock_movement_costs (variant_id, seq);
COMMENT ON COLUMN public.stock_movement_costs.seq IS
  'Order in which cost rows were written; the running average of each row follows from the rows before it.';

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
  v_total numeric(12,2);
  v_orig_id uuid;
  v_orig_seq bigint;
  v_orig_qty numeric(12,3);
  v_orig_total numeric(12,2);
  v_kept numeric(12,4);
  v_ravg numeric(12,4);
  v_rbasis numeric(12,3);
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
