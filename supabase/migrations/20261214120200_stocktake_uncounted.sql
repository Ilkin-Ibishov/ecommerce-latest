-- S4 WP3 (docs/archive/design-notes/s4-stock-flows.md §3, rules §3 full count, AC 20): the "0 sayilacaq" list of a full
-- count: every stock-tracked variant of the stocktake's store with on hand other than 0 and no count line. A
-- partial count has no list (no rows). The owner reads it before posting (GET /admin/stocktakes/:id/uncounted)
-- and post_stocktake (20261214120300) refuses unless the confirm matches it at posting (ST082, G-S4-7).
-- SECURITY DEFINER with an explicit store filter, after the store check on the stocktake (AR-18). No data changes.

CREATE FUNCTION public.stocktake_uncounted(p_stocktake_id uuid)
RETURNS TABLE(variant_id uuid, sku text, on_hand numeric)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid;
  v_full boolean;
BEGIN
  PERFORM public.assert_row_in_store('stocktakes', p_stocktake_id);
  SELECT st.store_id, st.is_full INTO v_store, v_full
  FROM public.stocktakes st WHERE st.id = p_stocktake_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stocktake not found: %', p_stocktake_id USING ERRCODE = 'P0002';
  END IF;
  IF NOT v_full THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT pv.id, pv.sku, pv.on_hand
  FROM public.product_variants pv
  WHERE pv.store_id = v_store
    AND pv.track_stock
    AND pv.on_hand <> 0
    AND NOT EXISTS (
      SELECT 1 FROM public.stocktake_lines stl
      WHERE stl.stocktake_id = p_stocktake_id AND stl.variant_id = pv.id
    )
  ORDER BY pv.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.stocktake_uncounted(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.stocktake_uncounted(uuid) TO store_api, service_role;
