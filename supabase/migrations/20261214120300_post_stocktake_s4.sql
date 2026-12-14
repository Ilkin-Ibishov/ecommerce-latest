-- S4 WP3 (design note §3 and "Lock order"; rules §3 count rules and opening cost; AC 17-20, AC 24, #321).
-- post_stocktake(p_stocktake_id, p_actor_id, p_confirmed_uncounted uuid[] DEFAULT NULL), from 20261213210420, now:
--   * posts at now() (an old draft's posting_date is ignored; the ST010 guard is gone, 20261214120000);
--   * a variant's snapshot is its latest by captured_at (an edited line is counted again, 20261214120100);
--   * ST009 also covers an unresolved item with 2+ lines that moved between its first and last captured_at;
--   * a full count must confirm exactly the uncounted list as it is at posting (ST082, DETAIL = JSON list); each
--     listed item gets a correction of -on hand with the reason of the count's lines;
--   * units counted in to an item with no cost (no opening cost, no average above 0, no free tick, no opening cost
--     of this opening count) are refused: ST060, DETAIL = JSON list, nothing written (#321);
--   * lock order: 1. the stocktake row; 2. the variants of its lines (a full count: every tracked variant of the
--     store) ORDER BY id FOR UPDATE; 3. opening costs, then movements ORDER BY variant_id (the cost trigger locks
--     each variant_costs row). S3 wrote variant_costs before any variant lock.
-- The 2-argument function is dropped; grants re-stated. No data changes.

DROP FUNCTION public.post_stocktake(uuid, uuid);

CREATE FUNCTION public.post_stocktake(p_stocktake_id uuid, p_actor_id uuid, p_confirmed_uncounted uuid[] DEFAULT NULL)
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
  v_no_cost jsonb;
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

  -- ST009: two or more lines of an item need the owner's resolution when they share a zone (or have none), or when
  -- the item moved between its first and last count.
  SELECT count(*) INTO v_count FROM (
    SELECT stl.variant_id
    FROM public.stocktake_lines stl
    LEFT JOIN public.stocktake_line_snapshots s ON s.line_id = stl.id
    WHERE stl.stocktake_id = p_stocktake_id
      AND NOT EXISTS (SELECT 1 FROM public.stocktake_resolutions sr
                      WHERE sr.stocktake_id = p_stocktake_id AND sr.variant_id = stl.variant_id)
    GROUP BY stl.variant_id
    HAVING count(*) > 1 AND (
      count(*) <> count(DISTINCT NULLIF(btrim(stl.location_note), ''))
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

  -- Full count: the owner's confirm must equal the uncounted list as it is now (G-S4-7).
  IF v_st.is_full THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('variant_id', u.variant_id, 'sku', u.sku, 'on_hand', u.on_hand,
             'title', (SELECT t.title FROM public.product_variants pv JOIN public.product_translations t
                       ON t.product_id = pv.product_id WHERE pv.id = u.variant_id
                       ORDER BY (t.lang_code = 'az') DESC, t.lang_code LIMIT 1)) ORDER BY u.variant_id), '[]'::jsonb)
    INTO v_uncounted
    FROM public.stocktake_uncounted(p_stocktake_id) u;
    IF EXISTS (SELECT 1 FROM jsonb_to_recordset(v_uncounted) u(variant_id uuid)
               WHERE u.variant_id <> ALL (COALESCE(p_confirmed_uncounted, '{}'::uuid[])))
       OR EXISTS (SELECT 1 FROM unnest(COALESCE(p_confirmed_uncounted, '{}'::uuid[])) c(variant_id)
                  WHERE c.variant_id NOT IN (SELECT u.variant_id FROM jsonb_to_recordset(v_uncounted) u(variant_id uuid))) THEN
      RAISE EXCEPTION 'Cannot post full stocktake %: confirm the items that will be set to 0', p_stocktake_id
        USING ERRCODE = 'ST082', DETAIL = v_uncounted::text;
    END IF;
    SELECT v_moves || COALESCE(jsonb_agg(jsonb_build_object('variant_id', u.variant_id, 'snap', u.on_hand,
             'delta', -u.on_hand, 'uncounted', true)), '[]'::jsonb)
    INTO v_moves
    FROM jsonb_to_recordset(v_uncounted) u(variant_id uuid, on_hand numeric);
  END IF;

  -- #321: no units come in to an item with no cost.
  SELECT jsonb_agg(jsonb_build_object('variant_id', pv.id, 'sku', pv.sku,
           'title', (SELECT t.title FROM public.product_translations t WHERE t.product_id = pv.product_id
                     ORDER BY (t.lang_code = 'az') DESC, t.lang_code LIMIT 1)) ORDER BY pv.id)
  INTO v_no_cost
  FROM jsonb_to_recordset(v_moves) d(variant_id uuid, delta numeric)
  JOIN public.product_variants pv ON pv.id = d.variant_id
  LEFT JOIN public.variant_costs vc ON vc.variant_id = d.variant_id
  WHERE d.delta > 0
    AND NOT (COALESCE(vc.cost_is_free, false) OR vc.opening_cost IS NOT NULL
             OR COALESCE(vc.avg_cost, 0) > 0 OR COALESCE(vc.cost_price, 0) > 0)
    AND NOT (v_st.is_opening_count AND EXISTS (SELECT 1 FROM public.stocktake_opening_costs soc
             WHERE soc.stocktake_id = p_stocktake_id AND soc.variant_id = d.variant_id));
  IF v_no_cost IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot post stocktake %: enter the cost of these products first', p_stocktake_id
      USING ERRCODE = 'ST060', DETAIL = v_no_cost::text;
  END IF;

  -- Lock 3: the opening count sets the opening cost and the average (cost columns are written only here), then
  -- the movements by variant; the cost trigger locks each variant_costs row.
  IF v_st.is_opening_count THEN
    PERFORM set_config('inventory.cost_write', 'on', true);
    INSERT INTO public.variant_costs (variant_id, store_id, opening_cost, cost_price, updated_at)
    SELECT soc.variant_id, soc.store_id, soc.opening_unit_cost, soc.opening_unit_cost, now()
    FROM public.stocktake_opening_costs soc
    WHERE soc.stocktake_id = p_stocktake_id
    ORDER BY soc.variant_id
    ON CONFLICT (variant_id) DO UPDATE SET opening_cost = EXCLUDED.opening_cost, avg_cost = EXCLUDED.opening_cost,
      cost_price = EXCLUDED.opening_cost, updated_at = now();
    PERFORM set_config('inventory.cost_write', 'off', true);
  END IF;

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

REVOKE ALL ON FUNCTION public.post_stocktake(uuid, uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.post_stocktake(uuid, uuid, uuid[]) TO store_api, service_role;
