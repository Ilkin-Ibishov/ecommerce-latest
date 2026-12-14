-- S4 WP3 (docs/archive/design-notes/s4-stock-flows.md §3, rules §3 "changing a line's quantity takes its time and the
-- system quantity again", AC 18): when a count line's quantity changes, its snapshot takes the variant's on hand and
-- the time again, so the movements counted against it are those after the new count. A change of zone or note only
-- keeps the snapshot. The insert trigger (trg_capture_stocktake_line_snapshot) is unchanged; post_stocktake picks
-- the latest snapshot by captured_at (20261214120300). No data changes: existing snapshots stay as they are.

CREATE FUNCTION public.trg_resnapshot_stocktake_line()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_on_hand numeric(12,3);
BEGIN
  SELECT COALESCE(pv.on_hand, 0) INTO v_on_hand
  FROM public.product_variants pv
  WHERE pv.id = NEW.variant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Variant not found: %', NEW.variant_id USING ERRCODE = 'ST002';
  END IF;

  INSERT INTO public.stocktake_line_snapshots (line_id, store_id, snapshot_on_hand, captured_at)
  VALUES (NEW.id, NEW.store_id, v_on_hand, now())
  ON CONFLICT (line_id) DO UPDATE
  SET snapshot_on_hand = EXCLUDED.snapshot_on_hand,
      captured_at = EXCLUDED.captured_at;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_resnapshot_stocktake_line() FROM PUBLIC, anon, authenticated, store_api;

CREATE TRIGGER trg_stocktake_lines_resnapshot
  AFTER UPDATE OF counted_quantity ON public.stocktake_lines
  FOR EACH ROW
  WHEN (OLD.counted_quantity IS DISTINCT FROM NEW.counted_quantity)
  EXECUTE FUNCTION public.trg_resnapshot_stocktake_line();
