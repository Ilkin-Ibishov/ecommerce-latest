-- #785: product_variants.barcode mirrors the variant's primary row in variant_barcodes (#411). Before, each writer
-- copied it by hand and the matrix create did not, so the two could differ. Now a trigger on variant_barcodes keeps
-- the mirror for every writer. Applies to an empty database and to one with rows; existing mirrors change only when
-- their variant's barcodes are next written (a mirror with no variant_barcodes row is legacy data and is kept).

CREATE FUNCTION public.trg_sync_variant_barcode_mirror()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid;
  v_variant uuid;
  v_old_variant uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_store := OLD.store_id;
    v_variant := OLD.variant_id;
  ELSE
    v_store := NEW.store_id;
    v_variant := NEW.variant_id;
    IF TG_OP = 'UPDATE' THEN
      v_old_variant := OLD.variant_id;
    END IF;
  END IF;

  UPDATE public.product_variants AS pv
  SET barcode = m.barcode, updated_at = now()
  FROM (
    SELECT v.id,
           (SELECT vb.barcode FROM public.variant_barcodes AS vb
            WHERE vb.store_id = v.store_id AND vb.variant_id = v.id AND vb.is_primary) AS barcode
    FROM public.product_variants AS v
    WHERE v.store_id = v_store AND v.id IN (v_variant, v_old_variant)
  ) AS m
  WHERE pv.store_id = v_store AND pv.id = m.id AND pv.barcode IS DISTINCT FROM m.barcode;
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_sync_variant_barcode_mirror() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_variant_barcodes_sync_mirror
  AFTER INSERT OR DELETE OR UPDATE OF barcode, is_primary, variant_id ON public.variant_barcodes
  FOR EACH ROW EXECUTE FUNCTION public.trg_sync_variant_barcode_mirror();
