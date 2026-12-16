-- Enforce strict 1-to-1 barcode uniqueness per store (#411).
-- Keep uq_variant_barcodes_variant_barcode for existing onConflict(variant_id, barcode) callers;
-- uq_variant_barcodes_store_barcode prevents the same barcode on two variants in one store.

WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY store_id, barcode
      ORDER BY is_primary DESC, created_at ASC, id ASC
    ) AS rn
  FROM public.variant_barcodes
)
DELETE FROM public.variant_barcodes vb
USING ranked r
WHERE vb.id = r.id
  AND r.rn > 1;

CREATE UNIQUE INDEX uq_variant_barcodes_store_barcode
  ON public.variant_barcodes USING btree (store_id, barcode);
