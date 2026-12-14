-- S4 audit fixes, findings 1, 2, 4 and 6 (docs/archive/audits/claude-s4-stock-flows-audit-counts-cost-proof.md).
-- post_stocktake(p_stocktake_id, p_actor_id, p_confirmed_uncounted jsonb DEFAULT NULL), from 20261214120300, now:
--   * finding 2: a full count's confirm is the list the owner saw, [{variant_id, on_hand}], and must equal the list at
--     posting item and quantity (stocktake_check_uncounted, 20261214150300; ST082 with the new list otherwise).
--     The uuid[] function is dropped: a confirm of ids alone cannot tell that a listed item moved after the tick;
--   * findings 1 and 4: the cost checks and the opening cost write moved to stocktake_apply_costs (20261214150400):
--     an opening cost of 0 needs the free tick (ST061), a cost row of 0 without the tick is no cost (ST060), and an
--     opening count's opening cost applies only to an item with no cost;
--   * finding 6: two lines are in the same zone when stocktake_zone_key (20261214150200) of their zones is equal.
-- Unchanged: posting at now(); the latest snapshot by captured_at; ST009 for a move between first and last count;
-- ST011, ST012, ST013; lock order 1. the stocktake row, 2. the variants of its lines (a full count: every tracked
-- variant of the store) ORDER BY id FOR UPDATE, 3. cost rows, then movements ORDER BY variant_id.
-- Grants re-stated (store_api, service_role). No data changes.

DROP FUNCTION public.post_stocktake(uuid, uuid, uuid[]);

CREATE FUNCTION public.post_stocktake(p_stocktake_id uuid, p_actor_id uuid, p_confirmed_uncounted jsonb DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_st public.stocktakes%ROWTYPE;
  v_tx uuid := gen_random_uuid();
  v_now timestamptz := now();
  v_count integer;
  v_variant uuid;
  v_moves jsonb;
  v_uncounted jsonb := '[]'::jsonb;
BEGIN
  PERFORM public.assert_row_in_store('stocktakes', p_stocktake_id);
  IF p_actor_id IS NULL THEN RAISE EXCEPTION 'Actor ID is required for stocktake posting' USING ERRCODE = 'ST007'; END IF;

  -- Lock 1: the stocktake row.
  SELECT * INTO v_st FROM public.stocktakes st WHERE st.id = p_stocktake_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Stocktake not found: %', p_stocktake_id USING ERRCODE = 'P0002'; END IF;
  IF v_st.status <> 'draft' THEN
    RAISE EXCEPTION 'Stocktake % is already % and cannot be posted', p_stocktake_id, v_st.status USING ERRCODE = 'ST003';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.stocktake_lines stl WHERE stl.stocktake_id = p_stocktake_id) THEN
    RAISE EXCEPTION 'Cannot post stocktake %: no lines have been entered', p_stocktake_id USING ERRCODE = 'ST004';
  END IF;

  -- Lock 2: every variant this posting checks or moves, by id.
  PERFORM 1 FROM public.product_variants pv
  WHERE pv.id IN (SELECT stl.variant_id FROM public.stocktake_lines stl WHERE stl.stocktake_id = p_stocktake_id)
     OR (v_st.is_full AND pv.store_id = v_st.store_id AND pv.track_stock)
  ORDER BY pv.id
  FOR UPDATE;

  -- ST009: two or more lines of an item need the owner's resolution when they share a zone (compared by
  -- stocktake_zone_key) or have none, or when the item moved between its first and last count.
  SELECT count(*) INTO v_count FROM (
    SELECT stl.variant_id
    FROM public.stocktake_lines stl
    LEFT JOIN public.stocktake_line_snapshots s ON s.line_id = stl.id
    WHERE stl.stocktake_id = p_stocktake_id
      AND NOT EXISTS (SELECT 1 FROM public.stocktake_resolutions sr
                      WHERE sr.stocktake_id = p_stocktake_id AND sr.variant_id = stl.variant_id)
    GROUP BY stl.variant_id
    HAVING count(*) > 1 AND (
      count(*) <> count(DISTINCT public.stocktake_zone_key(stl.location_note))
      OR EXISTS (SELECT 1 FROM public.stock_movements sm
                 WHERE sm.variant_id = stl.variant_id
                   AND sm.created_at > min(s.captured_at) AND sm.created_at < max(s.captured_at)))
  ) unresolved;
  IF v_count > 0 THEN
    RAISE EXCEPTION 'Cannot post stocktake %: % variants have conflicting scans requiring resolution',
      p_stocktake_id, v_count USING ERRCODE = 'ST009';
  END IF;

  -- ST011: a resolution recorded before its lines changed is stale.
  SELECT sr.variant_id INTO v_variant
  FROM public.stocktake_resolutions sr
  LEFT JOIN (
    SELECT stl.variant_id, count(*) AS n, max(GREATEST(stl.created_at, stl.updated_at)) AS latest
    FROM public.stocktake_lines stl WHERE stl.stocktake_id = p_stocktake_id GROUP BY stl.variant_id
  ) cur ON cur.variant_id = sr.variant_id
  WHERE sr.stocktake_id = p_stocktake_id
    AND (COALESCE(cur.n, 0) <> sr.resolved_line_count OR cur.latest > sr.resolved_latest_line_at)
  LIMIT 1;
  IF v_variant IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot post stocktake %: resolution for variant % is stale - lines changed after it was recorded',
      p_stocktake_id, v_variant USING ERRCODE = 'ST011';
  END IF;

  -- ST013: an override names the line it keeps.
  SELECT sr.variant_id INTO v_variant FROM public.stocktake_resolutions sr
  WHERE sr.stocktake_id = p_stocktake_id AND sr.resolution_type = 'override' AND sr.chosen_line_id IS NULL LIMIT 1;
  IF v_variant IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot post stocktake %: variant % has override resolution with no chosen line',
      p_stocktake_id, v_variant USING ERRCODE = 'ST013';
  END IF;

  -- Each counted variant: counted (or resolved) quantity against its snapshot (the override's line, else the latest).
  SELECT COALESCE(jsonb_agg(jsonb_build_object('variant_id', r.variant_id, 'snap', r.snap, 'delta', r.counted - r.snap,
           'uncounted', false)), '[]'::jsonb)
  INTO v_moves
  FROM (
    SELECT vs.variant_id,
      CASE WHEN sr.resolution_type IN ('override', 'sum') THEN sr.resolved_quantity ELSE vs.sum_counted END AS counted,
      CASE WHEN sr.resolution_type = 'override' THEN
        (SELECT s.snapshot_on_hand FROM public.stocktake_line_snapshots s WHERE s.line_id = sr.chosen_line_id)
      ELSE
        (SELECT s.snapshot_on_hand
         FROM public.stocktake_lines l
         JOIN public.stocktake_line_snapshots s ON s.line_id = l.id
         WHERE l.stocktake_id = p_stocktake_id AND l.variant_id = vs.variant_id
         ORDER BY s.captured_at DESC, l.created_at DESC, l.id DESC LIMIT 1)
      END AS snap
    FROM (SELECT stl.variant_id, sum(stl.counted_quantity) AS sum_counted FROM public.stocktake_lines stl
          WHERE stl.stocktake_id = p_stocktake_id GROUP BY stl.variant_id) vs
    LEFT JOIN public.stocktake_resolutions sr ON sr.stocktake_id = p_stocktake_id AND sr.variant_id = vs.variant_id
  ) r;

  SELECT d.variant_id INTO v_variant FROM jsonb_to_recordset(v_moves) d(variant_id uuid, snap numeric)
  WHERE d.snap IS NULL LIMIT 1;
  IF v_variant IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot post stocktake %: variant % has count lines with no system snapshot',
      p_stocktake_id, v_variant USING ERRCODE = 'ST012';
  END IF;

  -- Full count: the owner's confirm must equal the uncounted list as it is now, item and quantity (G-S4-7).
  IF v_st.is_full THEN
    v_uncounted := public.stocktake_check_uncounted(p_stocktake_id, p_confirmed_uncounted);
    SELECT v_moves || COALESCE(jsonb_agg(jsonb_build_object('variant_id', u.variant_id, 'snap', u.on_hand,
             'delta', -u.on_hand, 'uncounted', true)), '[]'::jsonb)
    INTO v_moves
    FROM jsonb_to_recordset(v_uncounted) u(variant_id uuid, on_hand numeric);
  END IF;

  -- #321 and lock 3: cost checks (ST061, ST060), then the opening costs of an opening count; the movements below
  -- by variant, the cost trigger locking each variant_costs row.
  PERFORM public.stocktake_apply_costs(p_stocktake_id, v_moves);

  -- An opening_balance movement may be negative: an opening count sets the true quantity over a placeholder.
  INSERT INTO public.stock_movements (
    store_id, variant_id, quantity_delta, reason, reference_type, reference_id, actor_id, note, posting_date, transaction_id
  )
  SELECT v_st.store_id, d.variant_id, d.delta,
    (CASE WHEN v_st.is_opening_count THEN 'opening_balance' ELSE 'stocktake_correction' END)::public.stock_movement_reason,
    'stocktake', v_st.id::text, p_actor_id,
    CASE WHEN v_st.is_opening_count THEN 'Opening count: ' ELSE 'Stocktake correction: ' END || v_st.stocktake_number
      || CASE WHEN d.uncounted THEN ' (not counted, set to 0)' ELSE '' END,
    v_now, v_tx
  FROM jsonb_to_recordset(v_moves) d(variant_id uuid, delta numeric, uncounted boolean)
  WHERE d.delta <> 0
  ORDER BY d.variant_id;

  UPDATE public.stocktakes
  SET status = 'posted', posting_date = v_now, transaction_id = v_tx, posted_by = p_actor_id,
      posted_at = v_now, updated_at = v_now
  WHERE id = p_stocktake_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.post_stocktake(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.post_stocktake(uuid, uuid, jsonb) TO store_api, service_role;
