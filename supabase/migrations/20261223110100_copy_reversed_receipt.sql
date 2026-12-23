-- A new draft from a reversed goods receipt, made in one transaction with its lines and costs.
-- copied_from_id is added empty; no row is rewritten. Purchase costs are copied inside the database and never returned,
-- so a caller without money.view can use it (rules §3).
-- Rollback: supabase/rollbacks/20261223110100_copy_reversed_receipt.down.sql
ALTER TABLE public.goods_receipts ADD COLUMN copied_from_id uuid;
ALTER TABLE public.goods_receipts ADD CONSTRAINT goods_receipts_copied_from_fkey
  FOREIGN KEY (store_id, copied_from_id) REFERENCES public.goods_receipts (store_id, id);
-- One copy per reversed receipt: a second press or a second screen opens the first copy. Deleting the draft frees it.
CREATE UNIQUE INDEX goods_receipts_copied_from_key ON public.goods_receipts (store_id, copied_from_id)
  WHERE copied_from_id IS NOT NULL;
COMMENT ON COLUMN public.goods_receipts.copied_from_id IS 'The reversed receipt this draft was made from.';

CREATE FUNCTION public.copy_reversed_goods_receipt(p_receipt_id uuid, p_actor_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_src public.goods_receipts%ROWTYPE;
  v_new_id uuid;
  v_new_number text;
  v_line record;
  v_line_id uuid;
BEGIN
  SELECT r.* INTO v_src FROM public.goods_receipts r
  WHERE r.store_id = v_store AND r.id = p_receipt_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Receipt not found: %', p_receipt_id USING ERRCODE = 'P0002';
  END IF;
  IF v_src.status <> 'reversed' THEN
    RAISE EXCEPTION 'Only a reversed receipt can be copied; receipt is %', v_src.status USING ERRCODE = 'ST006';
  END IF;

  SELECT r.id, r.receipt_number INTO v_new_id, v_new_number FROM public.goods_receipts r
  WHERE r.store_id = v_store AND r.copied_from_id = p_receipt_id;
  IF FOUND THEN
    RETURN jsonb_build_object('id', v_new_id, 'receipt_number', v_new_number, 'created', false);
  END IF;

  INSERT INTO public.goods_receipts (store_id, supplier_id, reference_note, note, status, created_by, copied_from_id)
  VALUES (v_store, v_src.supplier_id, v_src.reference_note, v_src.note, 'draft', p_actor_id, p_receipt_id)
  RETURNING id, receipt_number INTO v_new_id, v_new_number;

  INSERT INTO public.goods_receipt_costs (store_id, receipt_id, additional_costs)
  SELECT v_store, v_new_id, c.additional_costs FROM public.goods_receipt_costs c
  WHERE c.store_id = v_store AND c.receipt_id = p_receipt_id;

  FOR v_line IN
    SELECT l.variant_id, l.quantity, c.unit_cost, row_number() OVER (ORDER BY l.sort_order, l.id) AS place
    FROM public.goods_receipt_lines l
    LEFT JOIN public.goods_receipt_line_costs c ON c.store_id = v_store AND c.line_id = l.id
    WHERE l.store_id = v_store AND l.receipt_id = p_receipt_id
    ORDER BY l.sort_order, l.id
  LOOP
    INSERT INTO public.goods_receipt_lines (store_id, receipt_id, variant_id, quantity, sort_order)
    VALUES (v_store, v_new_id, v_line.variant_id, v_line.quantity, v_line.place)
    RETURNING id INTO v_line_id;
    IF v_line.unit_cost IS NOT NULL THEN
      INSERT INTO public.goods_receipt_line_costs (store_id, line_id, unit_cost)
      VALUES (v_store, v_line_id, v_line.unit_cost);
    END IF;
  END LOOP;

  RETURN jsonb_build_object('id', v_new_id, 'receipt_number', v_new_number, 'created', true);
END;
$function$;
REVOKE ALL ON FUNCTION public.copy_reversed_goods_receipt(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.copy_reversed_goods_receipt(uuid, uuid) TO service_role, store_api;
