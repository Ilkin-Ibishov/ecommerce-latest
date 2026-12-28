-- #817: backfill order_items.variant_id on existing lines where variant_id IS NULL.
-- Store with rows: each NULL-variant line takes the variant of its own reservation in the same store (active first,
-- then newest by created_at, then id) because that is the variant stock was held on; if the line has no reservation,
-- it takes its product's present default variant in the same store (matching what order_item_variants read before).
-- Lines that already have variant_id, or that have neither a reservation nor a default variant, are left unchanged.
-- Store with no rows (or no NULL-variant lines): no row changes.

UPDATE public.order_items AS oi
SET variant_id = resolved.variant_id
FROM (
  SELECT i.store_id,
         i.id,
         COALESCE(
           (SELECT r.variant_id
            FROM public.reservations AS r
            WHERE r.store_id = i.store_id AND r.order_item_id = i.id
            ORDER BY CASE WHEN r.status = 'active' THEN 0 ELSE 1 END, r.created_at DESC, r.id DESC
            LIMIT 1),
           (SELECT pv.id
            FROM public.product_variants AS pv
            WHERE pv.store_id = i.store_id AND pv.product_id = i.product_id AND pv.is_default
            LIMIT 1)
         ) AS variant_id
  FROM public.order_items AS i
  WHERE i.variant_id IS NULL
) AS resolved
WHERE oi.store_id = resolved.store_id
  AND oi.id = resolved.id
  AND oi.variant_id IS NULL
  AND resolved.variant_id IS NOT NULL;
