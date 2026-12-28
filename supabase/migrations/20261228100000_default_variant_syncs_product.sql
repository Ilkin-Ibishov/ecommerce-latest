-- #785: one writer keeps products.price and products.sku equal to the default variant.
-- Before: set_default_variant, PATCH /admin/variants/:id and PATCH /admin/products/:id/price each copied the price
-- (and only some copied the SKU). Now a trigger on product_variants does it for every writer, SQL or API.
-- Applies to an empty database and to one with rows: it only adds a trigger and replaces a function; existing rows
-- are aligned by 20261228100100_default_variant_sync_backfill.sql.

CREATE FUNCTION public.trg_sync_product_from_default_variant()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  -- A price at or above the old "was" price ends the sale, as set_default_variant did before (#754).
  UPDATE public.products AS p
  SET price = NEW.price,
      sku = NEW.sku,
      original_price = CASE
        WHEN p.original_price IS NOT NULL AND p.original_price <= NEW.price THEN NULL
        ELSE p.original_price
      END,
      is_on_sale = CASE
        WHEN p.is_on_sale AND p.original_price IS NOT NULL AND p.original_price <= NEW.price THEN false
        ELSE p.is_on_sale
      END
  WHERE p.store_id = NEW.store_id AND p.id = NEW.product_id
    AND (p.price IS DISTINCT FROM NEW.price
         OR p.sku IS DISTINCT FROM NEW.sku
         OR (p.original_price IS NOT NULL AND p.original_price <= NEW.price));
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_sync_product_from_default_variant() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_product_variants_sync_product
  AFTER INSERT OR UPDATE OF price, sku, is_default ON public.product_variants
  FOR EACH ROW WHEN (NEW.is_default) EXECUTE FUNCTION public.trg_sync_product_from_default_variant();

-- set_default_variant no longer copies the price itself: promoting the variant fires the trigger above.
-- Latest definition: 20261227221000_variant_lifecycle.sql. Signature, SECURITY DEFINER and grants unchanged.
CREATE OR REPLACE FUNCTION public.set_default_variant(p_variant_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid;
  v_product_id uuid;
  v_price numeric(10,2);
  v_archived_at timestamptz;
  v_was_default boolean;
BEGIN
  PERFORM public.assert_row_in_store('product_variants', p_variant_id);

  SELECT pv.store_id, pv.product_id
  INTO v_store, v_product_id
  FROM public.product_variants AS pv
  WHERE pv.id = p_variant_id;

  IF v_product_id IS NULL THEN
    RAISE EXCEPTION 'Variant % not found', p_variant_id USING ERRCODE = 'ST002';
  END IF;

  -- Lock all sibling variants in deterministic id order BEFORE reading mutable columns (H1).
  PERFORM 1
  FROM public.product_variants AS pv
  WHERE pv.store_id = v_store AND pv.product_id = v_product_id
  ORDER BY pv.id
  FOR UPDATE;

  SELECT pv.price, pv.archived_at, pv.is_default
  INTO v_price, v_archived_at, v_was_default
  FROM public.product_variants AS pv
  WHERE pv.store_id = v_store AND pv.id = p_variant_id;

  IF v_price IS NULL THEN
    RAISE EXCEPTION 'Variant % not found', p_variant_id USING ERRCODE = 'ST002';
  END IF;
  IF v_archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Archived variant % cannot be the default variant', p_variant_id USING ERRCODE = 'ST221';
  END IF;

  IF NOT v_was_default THEN
    PERFORM pg_catalog.set_config('app.switching_default_variant', 'on', true);
    UPDATE public.product_variants AS pv
    SET is_default = false, updated_at = now()
    WHERE pv.store_id = v_store AND pv.product_id = v_product_id AND pv.is_default AND pv.id <> p_variant_id;

    UPDATE public.product_variants AS pv
    SET is_default = true, updated_at = now()
    WHERE pv.store_id = v_store AND pv.id = p_variant_id AND NOT pv.is_default;
    PERFORM pg_catalog.set_config('app.switching_default_variant', 'off', true);
  END IF;
END;
$function$;
