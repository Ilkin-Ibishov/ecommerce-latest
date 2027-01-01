-- Phase 4 (#754): optional per-variant product images.
-- Applies cleanly to empty databases and databases with existing rows (existing images stay product-wide with variant_id = NULL).

ALTER TABLE public.product_images
  ADD COLUMN variant_id uuid;

ALTER TABLE public.product_images
  ADD CONSTRAINT product_images_variant_id_fkey
  FOREIGN KEY (store_id, variant_id)
  REFERENCES public.product_variants (store_id, id)
  ON DELETE SET NULL (variant_id);

CREATE INDEX idx_product_images_product_variant_sort
  ON public.product_images USING btree (product_id, variant_id, sort_order);

-- Ensure an image can only link to a variant belonging to the same product (and store via FK).
CREATE OR REPLACE FUNCTION public.trg_guard_image_variant_product()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_variant_product_id uuid;
BEGIN
  IF NEW.variant_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT pv.product_id INTO v_variant_product_id
  FROM public.product_variants AS pv
  WHERE pv.store_id = NEW.store_id AND pv.id = NEW.variant_id;
  IF v_variant_product_id IS NOT NULL AND v_variant_product_id <> NEW.product_id THEN
    RAISE EXCEPTION 'Image variant % does not belong to product %', NEW.variant_id, NEW.product_id USING ERRCODE = 'ST223';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_guard_image_variant_product() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_guard_image_variant_product
  BEFORE INSERT OR UPDATE OF variant_id, product_id ON public.product_images
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_image_variant_product();
