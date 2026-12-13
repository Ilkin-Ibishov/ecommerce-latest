-- S3: a receipt's extra costs change only while it is a draft. A receipt cancel reads them again to take the
-- landed cost back out, so an edit after posting would make the cancel take out a different cost than went in.

CREATE FUNCTION public.trg_guard_receipt_costs_draft()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_receipt uuid;
  v_status text;
BEGIN
  FOREACH v_receipt IN ARRAY CASE
    WHEN TG_OP = 'INSERT' THEN ARRAY[NEW.receipt_id]
    WHEN TG_OP = 'DELETE' THEN ARRAY[OLD.receipt_id]
    ELSE ARRAY[OLD.receipt_id, NEW.receipt_id]
  END LOOP
    SELECT gr.status INTO v_status FROM public.goods_receipts gr WHERE gr.id = v_receipt FOR SHARE;
    IF NOT FOUND THEN
      -- ON DELETE CASCADE of a draft receipt: the header is already gone (a posted one cannot be deleted).
      IF TG_OP = 'DELETE' THEN
        CONTINUE;
      END IF;
      RAISE EXCEPTION 'Cannot % on goods_receipt_costs: receipt % not found', TG_OP, v_receipt
        USING ERRCODE = '55000';
    END IF;
    IF v_status <> 'draft' THEN
      RAISE EXCEPTION 'Cannot % on goods_receipt_costs: receipt status is % (must be draft)', TG_OP, v_status
        USING ERRCODE = '55000';
    END IF;
  END LOOP;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.trg_guard_receipt_costs_draft() FROM PUBLIC, anon, authenticated, store_api;

CREATE TRIGGER goods_receipt_costs_guard_draft
  BEFORE INSERT OR UPDATE OR DELETE ON public.goods_receipt_costs
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_receipt_costs_draft();
