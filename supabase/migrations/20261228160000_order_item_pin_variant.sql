-- #817: pin order_items.variant_id to the product's default variant when the line is written without one.
-- Why: order_item_variants(order) resolves a NULL variant_id to the product's current default at read time, while
-- reserve_order_stock holds the default at placement; after set_default_variant, assign_order_stock, restock and
-- returns act on the new default while the hold sits on the old one (STK-06), and returns refuse NULL (ST160).
-- BEFORE triggers run in name order: trg_order_items_pin_variant sorts before trg_order_items_zz_product_on_sale, so
-- the archived/hidden check sees the pinned variant. A product with no default variant leaves variant_id NULL
-- (reserve_order_stock already refuses that with ST002).
-- Works on an empty database and on one with rows: it only creates a function and a BEFORE INSERT trigger; existing
-- rows with variant_id IS NULL are backfilled by 20261228160100_order_item_pin_variant_backfill.sql.

CREATE FUNCTION public.trg_order_item_pin_variant()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NEW.variant_id IS NULL AND NEW.product_id IS NOT NULL THEN
    SELECT pv.id INTO NEW.variant_id
    FROM public.product_variants AS pv
    WHERE pv.store_id = NEW.store_id
      AND pv.product_id = NEW.product_id
      AND pv.is_default;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_order_item_pin_variant() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_order_items_pin_variant
  BEFORE INSERT ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.trg_order_item_pin_variant();
