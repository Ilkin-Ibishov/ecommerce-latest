-- S13 gift boxes: assembly movements name what they belong to. 'assembly_confirm' (parts out and boxes in of one
-- confirm), 'assembly_batch' (a part damaged while preparing a batch), 'assembly_break' (boxes broken back into
-- parts). Existing rows keep their reference types: the same on an empty database and on one with rows.
ALTER TABLE public.stock_movements DROP CONSTRAINT stock_movements_reference_type_check;
ALTER TABLE public.stock_movements ADD CONSTRAINT stock_movements_reference_type_check
  CHECK (reference_type = ANY (ARRAY['order'::text, 'goods_receipt_line'::text, 'purchase_order'::text,
    'stocktake'::text, 'manual'::text, 'reservation'::text, 'counter_sale'::text,
    'assembly_confirm'::text, 'assembly_batch'::text, 'assembly_break'::text]));
