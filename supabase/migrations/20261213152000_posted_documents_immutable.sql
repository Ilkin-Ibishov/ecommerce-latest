-- Stock audit 2026-12-13, AR-12: posted stock documents cannot be changed in the database.
-- Before this, only lines were guarded (trg_guard_document_line_draft) and only non-draft deletes were blocked. A route
-- bug or a console query could flip a posted receipt back to draft (a second post would then duplicate every movement)
-- or rewrite a counter sale's line totals after the money was taken.
-- Each header may only move along its own path, and a step may only touch the columns that step needs:
--   goods_receipts:  draft -> posted (any column) -> reversed (status, updated_at)
--   stocktakes:      draft -> posted | cancelled (any column)
--   counter_sales:   posted | needs_owner -> voided (status, voided_by, voided_at, void_reason)
--                    needs_owner -> posted (status, resolved_by, resolved_at)
--                    posted -> needs_owner (status, needs_owner_reason) only while the sale has no stock movement,
--                    which is how post_counter_sale parks a sale it could not post
-- counter_sale_lines may only change posted_after_count (set by post_pending_counter_sale and void_counter_sale)
-- and are never deleted. A draft document stays editable. purge_store_data disables user triggers, so it is unaffected.
-- The transitions come from post_goods_receipt, reverse_goods_receipt, post_stocktake, post_counter_sale,
-- post_pending_counter_sale and void_counter_sale as they stand after 20261213151300, and the receipt and stocktake
-- update routes, which change drafts only. New trigger functions only, so it applies the same way to an empty
-- database and to one with rows.

CREATE FUNCTION public.trg_guard_document_header_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_changed text[];
  v_allowed text[];
  v_step text := OLD.status || '->' || NEW.status;
BEGIN
  SELECT coalesce(pg_catalog.array_agg(n.key), '{}')
  INTO v_changed
  FROM pg_catalog.jsonb_each(pg_catalog.to_jsonb(NEW)) AS n
  WHERE n.value IS DISTINCT FROM (pg_catalog.to_jsonb(OLD) -> n.key);

  IF pg_catalog.cardinality(v_changed) = 0 THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'goods_receipts' THEN
    IF v_step IN ('draft->draft', 'draft->posted') THEN
      RETURN NEW;
    ELSIF v_step = 'posted->reversed' THEN
      v_allowed := ARRAY['status', 'updated_at'];
    END IF;
  ELSIF TG_TABLE_NAME = 'stocktakes' THEN
    IF v_step IN ('draft->draft', 'draft->posted', 'draft->cancelled') THEN
      RETURN NEW;
    END IF;
  ELSIF TG_TABLE_NAME = 'counter_sales' THEN
    IF v_step IN ('posted->voided', 'needs_owner->voided') THEN
      v_allowed := ARRAY['status', 'voided_by', 'voided_at', 'void_reason'];
    ELSIF v_step = 'needs_owner->posted' THEN
      v_allowed := ARRAY['status', 'resolved_by', 'resolved_at'];
    ELSIF v_step = 'posted->needs_owner' AND NOT EXISTS (
      SELECT 1 FROM public.stock_movements AS sm
      WHERE sm.reference_type = 'counter_sale' AND sm.reference_id = OLD.id::text
    ) THEN
      v_allowed := ARRAY['status', 'needs_owner_reason'];
    END IF;
  ELSE
    RAISE EXCEPTION 'Unexpected table % for trg_guard_document_header_update', TG_TABLE_NAME
      USING ERRCODE = '55000';
  END IF;

  IF v_allowed IS NULL OR NOT (v_changed <@ v_allowed) THEN
    RAISE EXCEPTION 'Cannot change % % from status % to %: posted documents are immutable (changed: %)',
      TG_TABLE_NAME, OLD.id, OLD.status, NEW.status, pg_catalog.array_to_string(v_changed, ', ')
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER goods_receipts_guard_header_update
BEFORE UPDATE ON public.goods_receipts
FOR EACH ROW EXECUTE FUNCTION public.trg_guard_document_header_update();

CREATE TRIGGER stocktakes_guard_header_update
BEFORE UPDATE ON public.stocktakes
FOR EACH ROW EXECUTE FUNCTION public.trg_guard_document_header_update();

CREATE TRIGGER counter_sales_guard_header_update
BEFORE UPDATE ON public.counter_sales
FOR EACH ROW EXECUTE FUNCTION public.trg_guard_document_header_update();

CREATE FUNCTION public.trg_guard_counter_sale_line_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'counter_sale_lines are immutable: deletes are forbidden' USING ERRCODE = '55000';
  END IF;
  IF (pg_catalog.to_jsonb(NEW) - 'posted_after_count') IS DISTINCT FROM (pg_catalog.to_jsonb(OLD) - 'posted_after_count') THEN
    RAISE EXCEPTION 'counter_sale_lines are immutable: only posted_after_count may change' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER counter_sale_lines_guard_change
BEFORE UPDATE OR DELETE ON public.counter_sale_lines
FOR EACH ROW EXECUTE FUNCTION public.trg_guard_counter_sale_line_change();

REVOKE ALL ON FUNCTION public.trg_guard_document_header_update() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_guard_counter_sale_line_change() FROM PUBLIC, anon, authenticated;
