-- The older API must run first. Copies stay as ordinary receipts; only the link to their origin is lost.
DROP FUNCTION public.copy_reversed_goods_receipt(uuid, uuid);
DROP INDEX public.goods_receipts_copied_from_key;
ALTER TABLE public.goods_receipts DROP CONSTRAINT goods_receipts_copied_from_fkey, DROP COLUMN copied_from_id;
