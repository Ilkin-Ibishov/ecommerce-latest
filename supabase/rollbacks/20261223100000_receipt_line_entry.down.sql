-- Deploy the API without the function first: POST /admin/receipts/:id/lines calls it.
DROP FUNCTION public.add_goods_receipt_line(uuid, uuid, integer, numeric, integer, uuid, boolean);
ALTER TABLE public.goods_receipt_lines DROP COLUMN entry_ids;
