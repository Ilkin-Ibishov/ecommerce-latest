-- The older API must run first: the new one sends no number. Receipts already numbered in sequence keep their numbers.
ALTER TABLE public.goods_receipts ALTER COLUMN receipt_number DROP DEFAULT;
DROP FUNCTION public.next_goods_receipt_number();
