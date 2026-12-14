-- S4 audit fix, finding 7 (docs/archive/audits/claude-s4-stock-flows-audit-counts-cost-proof.md; AC 18; rules §3 "movements
-- after that time are added to the expected quantity"): a count line's snapshot read product_variants.on_hand with
-- no lock, so a till sale that had locked the variant and written its movement but not yet committed was missed:
-- the snapshot took the old quantity, the sale's units then left on hand, and posting counted them lost a second
-- time (on hand 7, sale of 2 in flight, counted 5: posting wrote -2 and left 3 for a shelf of 5). Neither the
-- re-snapshot nor the "moved between counts" check (ST009, two or more lines only) catches it.
-- Decision: both snapshot triggers read the variant FOR SHARE. A line save then waits for a sale in flight on that
-- item (milliseconds, the sale's own transaction) and reads the quantity after it; a sale waits for a line save the
-- same way. Lock order is kept: the line guard takes the stocktake row (FOR SHARE) before this variant lock, as
-- post_stocktake takes the stocktake then the variants; a till sale takes no stocktake row.
-- Bodies copied from 20261130061537 (trg_capture_stocktake_line_snapshot) and 20261214120100
-- (trg_resnapshot_stocktake_line); only FOR SHARE is new. SECURITY DEFINER, search_path, triggers and grants
-- unchanged. No data changes.

CREATE OR REPLACE FUNCTION public.trg_capture_stocktake_line_snapshot()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_current_on_hand numeric(12,3);
BEGIN
  -- Authoritative system on-hand read at the microsecond of line creation; FOR SHARE waits for a sale in flight.
  SELECT COALESCE(on_hand, 0) INTO v_current_on_hand
  FROM public.product_variants
  WHERE id = NEW.variant_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Variant not found: %', NEW.variant_id USING ERRCODE = 'ST002';
  END IF;

  INSERT INTO public.stocktake_line_snapshots (
    line_id,
    snapshot_on_hand,
    captured_at
  ) VALUES (
    NEW.id,
    v_current_on_hand,
    now()
  );

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_resnapshot_stocktake_line()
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
  WHERE pv.id = NEW.variant_id
  FOR SHARE;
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
