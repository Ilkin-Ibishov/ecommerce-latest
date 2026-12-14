-- S4 audit fixes, findings 1 and 4 (docs/archive/audits/claude-s4-stock-flows-audit-counts-cost-proof.md; rules §2 opening
-- cost "required, entered by the owner, 0 only with the explicit 'pulsuz' tick"; #321; set_opening_cost "set once,
-- any later change is a correction"). Moved out of post_stocktake (20261214150500), which calls it after the
-- stocktake and the variants are locked (lock order step 3: cost rows only after their variants).
-- An item "has a cost" when its cost row is free (the tick), or its opening cost, average or cost is above 0. A cost
-- row of 0 without the tick is no cost (finding 1: before, any opening cost row counted, 0 included).
--   1. An opening count's opening cost applies only to an item with no cost (finding 4: before, it overwrote the
--      opening cost and the average of an item that had one, revaluing units bought at another price with no
--      correction record). For an item with a cost it is not used: its units come in at its own average.
--   2. ST061 (as set_opening_cost): an opening cost of 0 without the tick, on an item it applies to. DETAIL = items.
--   3. ST060: units counted in to an item with no cost and no usable opening cost of this count. DETAIL = items.
--   4. The opening costs that apply are written: opening cost, average and cost, and the free tick.
-- Internal: no client grant. No data changes.

CREATE FUNCTION public.stocktake_apply_costs(p_stocktake_id uuid, p_moves jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_opening boolean;
  v_items jsonb;
  v_rows jsonb;
BEGIN
  SELECT st.is_opening_count INTO v_opening FROM public.stocktakes st WHERE st.id = p_stocktake_id;

  -- 1 and 2: the count's opening costs that apply (items with no cost); 0 needs the tick.
  SELECT COALESCE(jsonb_agg(jsonb_build_object('variant_id', soc.variant_id, 'store_id', soc.store_id,
           'cost', soc.opening_unit_cost, 'free', soc.cost_is_free) ORDER BY soc.variant_id), '[]'::jsonb)
  INTO v_rows
  FROM public.stocktake_opening_costs soc
  LEFT JOIN public.variant_costs vc ON vc.variant_id = soc.variant_id
  WHERE v_opening AND soc.stocktake_id = p_stocktake_id
    AND NOT (COALESCE(vc.cost_is_free, false) OR COALESCE(vc.opening_cost, 0) > 0
             OR COALESCE(vc.avg_cost, 0) > 0 OR COALESCE(vc.cost_price, 0) > 0);

  SELECT jsonb_agg(jsonb_build_object('variant_id', pv.id, 'sku', pv.sku,
           'title', (SELECT t.title FROM public.product_translations t WHERE t.product_id = pv.product_id
                     ORDER BY (t.lang_code = 'az') DESC, t.lang_code LIMIT 1)) ORDER BY pv.id)
  INTO v_items
  FROM jsonb_to_recordset(v_rows) r(variant_id uuid, cost numeric, free boolean)
  JOIN public.product_variants pv ON pv.id = r.variant_id
  WHERE r.cost = 0 AND NOT r.free;
  IF v_items IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot post stocktake %: an opening cost of 0 needs the free tick', p_stocktake_id
      USING ERRCODE = 'ST061', DETAIL = v_items::text;
  END IF;

  -- 3: no units come in to an item with no cost (#321).
  SELECT jsonb_agg(jsonb_build_object('variant_id', pv.id, 'sku', pv.sku,
           'title', (SELECT t.title FROM public.product_translations t WHERE t.product_id = pv.product_id
                     ORDER BY (t.lang_code = 'az') DESC, t.lang_code LIMIT 1)) ORDER BY pv.id)
  INTO v_items
  FROM jsonb_to_recordset(p_moves) d(variant_id uuid, delta numeric)
  JOIN public.product_variants pv ON pv.id = d.variant_id
  LEFT JOIN public.variant_costs vc ON vc.variant_id = d.variant_id
  WHERE d.delta > 0
    AND NOT (COALESCE(vc.cost_is_free, false) OR COALESCE(vc.opening_cost, 0) > 0
             OR COALESCE(vc.avg_cost, 0) > 0 OR COALESCE(vc.cost_price, 0) > 0)
    AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset(v_rows) r(variant_id uuid) WHERE r.variant_id = d.variant_id);
  IF v_items IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot post stocktake %: enter the cost of these products first', p_stocktake_id
      USING ERRCODE = 'ST060', DETAIL = v_items::text;
  END IF;

  -- 4: cost columns are written only here and by the cost engine.
  PERFORM set_config('inventory.cost_write', 'on', true);
  INSERT INTO public.variant_costs (variant_id, store_id, opening_cost, cost_price, cost_is_free, updated_at)
  SELECT r.variant_id, r.store_id, r.cost, r.cost, r.cost = 0 AND r.free, now()
  FROM jsonb_to_recordset(v_rows) r(variant_id uuid, store_id uuid, cost numeric, free boolean)
  ORDER BY r.variant_id
  ON CONFLICT (variant_id) DO UPDATE SET opening_cost = EXCLUDED.opening_cost, avg_cost = EXCLUDED.opening_cost,
    cost_price = EXCLUDED.opening_cost, cost_is_free = EXCLUDED.cost_is_free, updated_at = now();
  PERFORM set_config('inventory.cost_write', 'off', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.stocktake_apply_costs(uuid, jsonb) FROM PUBLIC, anon, authenticated, store_api;
