-- S4 audit fix, finding 2 (docs/archive/audits/claude-s4-stock-flows-audit-counts-cost-proof.md; rules §3 "if the list changes
-- between the owner's tick and posting (a sale or a receipt moved an item), posting is refused and the new list is
-- shown for a new tick"; AC 20): post_stocktake compared the owner's confirm as a set of variant ids, so a listed item
-- whose on hand changed after the tick (10 received, or 2 sold) was still set to 0 at its new quantity. The confirm
-- now holds what the owner saw, {variant_id, on_hand} per item, and must equal the list as it is at posting, item and
-- quantity; otherwise ST082 with the new list (variant_id, sku, title, on_hand) in DETAIL.
-- stocktake_check_uncounted returns that list (the items post_stocktake sets to 0). Called by post_stocktake
-- (20261214150500) after it locked the stocktake and every tracked variant of the store, so the list cannot change
-- under it. Internal: no client grant. No data changes.

CREATE FUNCTION public.stocktake_check_uncounted(p_stocktake_id uuid, p_confirmed jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_list jsonb;
  v_confirmed jsonb := COALESCE(p_confirmed, '[]'::jsonb);
BEGIN
  IF jsonb_typeof(v_confirmed) <> 'array' THEN
    RAISE EXCEPTION 'The confirm is a list of {variant_id, on_hand}' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('variant_id', u.variant_id, 'sku', u.sku, 'on_hand', u.on_hand,
           'title', (SELECT t.title FROM public.product_variants pv JOIN public.product_translations t
                     ON t.product_id = pv.product_id WHERE pv.id = u.variant_id
                     ORDER BY (t.lang_code = 'az') DESC, t.lang_code LIMIT 1)) ORDER BY u.variant_id), '[]'::jsonb)
  INTO v_list
  FROM public.stocktake_uncounted(p_stocktake_id) u;

  IF EXISTS (
    (SELECT l.variant_id, l.on_hand FROM jsonb_to_recordset(v_list) l(variant_id uuid, on_hand numeric)
     EXCEPT
     SELECT c.variant_id, c.on_hand FROM jsonb_to_recordset(v_confirmed) c(variant_id uuid, on_hand numeric))
    UNION ALL
    (SELECT c.variant_id, c.on_hand FROM jsonb_to_recordset(v_confirmed) c(variant_id uuid, on_hand numeric)
     EXCEPT
     SELECT l.variant_id, l.on_hand FROM jsonb_to_recordset(v_list) l(variant_id uuid, on_hand numeric))
  ) THEN
    RAISE EXCEPTION 'Cannot post full stocktake %: confirm the items that will be set to 0', p_stocktake_id
      USING ERRCODE = 'ST082', DETAIL = v_list::text;
  END IF;
  RETURN v_list;
END;
$function$;

REVOKE ALL ON FUNCTION public.stocktake_check_uncounted(uuid, jsonb) FROM PUBLIC, anon, authenticated, store_api;
