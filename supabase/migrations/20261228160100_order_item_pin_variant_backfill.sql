-- #817: backfill order_items.variant_id on existing lines where variant_id IS NULL.
-- Store with rows: each NULL-variant line takes, in the same store, the first of:
--   1. the variant of its active hold: the stock is still on the shelf, kept for it;
--   2. the variant the order's online_sale movement took: after a default switch it can differ from the finished hold
--      (the bug itself), and a return must go back to what really left. A variant another line of the order names
--      comes last, because that movement is most likely the other line's;
--   3. the variant of its newest finished hold;
--   4. its product's present default variant (what order_item_variants read before).
-- Lines that already have variant_id, or that have none of the four, are left unchanged.
-- Store with no rows (or no NULL-variant lines): no row changes.

UPDATE public.order_items AS oi
SET variant_id = resolved.variant_id
FROM (
  SELECT i.store_id,
         i.id,
         COALESCE(
           (SELECT r.variant_id
            FROM public.reservations AS r
            WHERE r.store_id = i.store_id AND r.order_item_id = i.id AND r.status = 'active'
            ORDER BY r.created_at DESC, r.id DESC
            LIMIT 1),
           (SELECT m.variant_id
            FROM public.stock_movements AS m
            JOIN public.product_variants AS mv ON mv.id = m.variant_id AND mv.store_id = m.store_id
            WHERE m.store_id = i.store_id AND m.reference_type = 'order' AND m.reference_id = i.order_id::text
              AND m.reason = 'online_sale' AND mv.product_id = i.product_id
            ORDER BY EXISTS (SELECT 1 FROM public.order_items AS o2
                             WHERE o2.order_id = i.order_id AND o2.variant_id = m.variant_id),
                     m.created_at DESC, m.id DESC
            LIMIT 1),
           (SELECT r.variant_id
            FROM public.reservations AS r
            WHERE r.store_id = i.store_id AND r.order_item_id = i.id
            ORDER BY r.created_at DESC, r.id DESC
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
