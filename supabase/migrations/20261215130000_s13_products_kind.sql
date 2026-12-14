-- S13 gift boxes (docs/archive/design-notes/s13-gift-boxes.md, rules §11): a product is a single item or a gift box
-- ("bundle"). A box has exactly one variant: its prepared boxes. Existing products stay "single" (column default), so
-- this applies the same way to an empty database and to one with rows.
ALTER TABLE public.products
  ADD COLUMN kind text NOT NULL DEFAULT 'single',
  ADD CONSTRAINT chk_products_kind CHECK (kind IN ('single', 'bundle'));

CREATE FUNCTION public.trg_box_single_variant()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM public.products p WHERE p.id = NEW.product_id AND p.kind = 'bundle')
     AND EXISTS (SELECT 1 FROM public.product_variants pv WHERE pv.product_id = NEW.product_id AND pv.id <> NEW.id) THEN
    RAISE EXCEPTION 'A gift box has exactly one variant' USING ERRCODE = 'ST130';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_box_single_variant() FROM PUBLIC, anon, authenticated, store_api;

CREATE TRIGGER trg_product_variants_box_single BEFORE INSERT OR UPDATE OF product_id ON public.product_variants
  FOR EACH ROW EXECUTE FUNCTION public.trg_box_single_variant();

-- A product's kind is set when it is created and never changes: a box's sales and parts depend on it.
CREATE FUNCTION public.trg_product_kind_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.kind IS DISTINCT FROM OLD.kind THEN
    RAISE EXCEPTION 'A product''s kind cannot change' USING ERRCODE = 'ST130';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_product_kind_immutable() FROM PUBLIC, anon, authenticated, store_api;

CREATE TRIGGER trg_products_kind_immutable BEFORE UPDATE OF kind ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.trg_product_kind_immutable();
