-- #785: align existing products with their default variant once, so the new sync trigger starts from equal values.
-- Store with products: a product whose price or SKU differs from its default variant takes the variant's values
-- (the variant is what is sold), and a "was" price at or below that price is dropped as the trigger does.
-- Store with none, or with no drift: no row changes. Products without a default variant are left alone.
-- SKUs are cleared first and then set, so two drifted products that swap SKUs cannot hit products_store_sku_key.

-- A stale products.sku that another product's default variant now owns is cleared too (that product keeps no claim).
UPDATE public.products AS p
SET sku = NULL
WHERE EXISTS (
        SELECT 1 FROM public.product_variants AS v
        WHERE v.store_id = p.store_id AND v.product_id = p.id AND v.is_default AND p.sku IS DISTINCT FROM v.sku)
   OR EXISTS (
        SELECT 1 FROM public.product_variants AS o
        WHERE o.store_id = p.store_id AND o.product_id <> p.id AND o.is_default AND o.sku = p.sku);

UPDATE public.products AS p
SET price = v.price,
    sku = v.sku,
    original_price = CASE
      WHEN p.original_price IS NOT NULL AND p.original_price <= v.price THEN NULL
      ELSE p.original_price
    END,
    is_on_sale = CASE
      WHEN p.is_on_sale AND p.original_price IS NOT NULL AND p.original_price <= v.price THEN false
      ELSE p.is_on_sale
    END
FROM public.product_variants AS v
WHERE v.store_id = p.store_id AND v.product_id = p.id AND v.is_default
  AND (p.price IS DISTINCT FROM v.price
       OR p.sku IS DISTINCT FROM v.sku
       OR (p.original_price IS NOT NULL AND p.original_price <= v.price));
