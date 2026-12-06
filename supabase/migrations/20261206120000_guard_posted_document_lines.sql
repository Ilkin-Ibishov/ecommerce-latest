-- STK-004 / API-003: Guard goods_receipt_lines, goods_receipt_line_costs, and
-- stocktake_lines against mutations on non-draft parent documents, and prevent
-- deleting non-draft receipt or stocktake headers (closing ON DELETE CASCADE bypass).
-- Existing rows are not touched; post_goods_receipt, reverse_goods_receipt, and
-- post_stocktake do not mutate line tables and remain unaffected.

CREATE FUNCTION public.trg_guard_non_draft_document_delete()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF OLD.status <> 'draft' THEN
    RAISE EXCEPTION 'Cannot delete % % with status %; only draft documents can be deleted',
      TG_TABLE_NAME, OLD.id, OLD.status
      USING ERRCODE = '55000';
  END IF;
  RETURN OLD;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.trg_guard_non_draft_document_delete() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER goods_receipts_guard_non_draft_delete
  BEFORE DELETE ON public.goods_receipts
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_non_draft_document_delete();

CREATE TRIGGER stocktakes_guard_non_draft_delete
  BEFORE DELETE ON public.stocktakes
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_non_draft_document_delete();

CREATE FUNCTION public.trg_guard_document_line_draft()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_old_parent uuid;
  v_new_parent uuid;
  v_parents    uuid[];
  v_parent_id  uuid;
  v_status     text;
BEGIN
  IF TG_TABLE_NAME = 'goods_receipt_lines' THEN
    IF TG_OP <> 'INSERT' THEN v_old_parent := OLD.receipt_id; END IF;
    IF TG_OP <> 'DELETE' THEN v_new_parent := NEW.receipt_id; END IF;
  ELSIF TG_TABLE_NAME = 'goods_receipt_line_costs' THEN
    IF TG_OP <> 'INSERT' THEN v_old_parent := OLD.line_id; END IF;
    IF TG_OP <> 'DELETE' THEN v_new_parent := NEW.line_id; END IF;
  ELSIF TG_TABLE_NAME = 'stocktake_lines' THEN
    IF TG_OP <> 'INSERT' THEN v_old_parent := OLD.stocktake_id; END IF;
    IF TG_OP <> 'DELETE' THEN v_new_parent := NEW.stocktake_id; END IF;
  ELSE
    RAISE EXCEPTION 'Unexpected table % for trg_guard_document_line_draft', TG_TABLE_NAME
      USING ERRCODE = '55000';
  END IF;

  v_parents := CASE
    WHEN TG_OP = 'INSERT' THEN ARRAY[v_new_parent]
    WHEN TG_OP = 'DELETE' THEN ARRAY[v_old_parent]
    WHEN v_new_parent IS DISTINCT FROM v_old_parent THEN ARRAY[v_old_parent, v_new_parent]
    ELSE ARRAY[v_old_parent]
  END;

  FOREACH v_parent_id IN ARRAY v_parents LOOP
    IF TG_TABLE_NAME = 'goods_receipt_lines' THEN
      SELECT gr.status INTO v_status
      FROM public.goods_receipts AS gr
      WHERE gr.id = v_parent_id
      FOR SHARE;
    ELSIF TG_TABLE_NAME = 'goods_receipt_line_costs' THEN
      SELECT gr.status INTO v_status
      FROM public.goods_receipt_lines AS grl
      JOIN public.goods_receipts AS gr ON gr.id = grl.receipt_id
      WHERE grl.id = v_parent_id
      FOR SHARE OF gr;
    ELSE
      SELECT st.status INTO v_status
      FROM public.stocktakes AS st
      WHERE st.id = v_parent_id
      FOR SHARE;
    END IF;

    IF NOT FOUND THEN
      -- During ON DELETE CASCADE of a draft header/line, the parent row is already gone;
      -- non-draft headers are blocked by *_guard_non_draft_delete.
      IF TG_OP = 'DELETE' THEN
        CONTINUE;
      END IF;
      RAISE EXCEPTION 'Cannot % on %: parent % not found', TG_OP, TG_TABLE_NAME, v_parent_id
        USING ERRCODE = '55000';
    END IF;

    IF v_status <> 'draft' THEN
      RAISE EXCEPTION 'Cannot % on %: parent document status is % (must be draft)',
        TG_OP, TG_TABLE_NAME, v_status
        USING ERRCODE = '55000';
    END IF;
  END LOOP;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.trg_guard_document_line_draft() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER goods_receipt_lines_guard_draft
  BEFORE INSERT OR UPDATE OR DELETE ON public.goods_receipt_lines
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_document_line_draft();

CREATE TRIGGER goods_receipt_line_costs_guard_draft
  BEFORE INSERT OR UPDATE OR DELETE ON public.goods_receipt_line_costs
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_document_line_draft();

CREATE TRIGGER stocktake_lines_guard_draft
  BEFORE INSERT OR UPDATE OR DELETE ON public.stocktake_lines
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_document_line_draft();
