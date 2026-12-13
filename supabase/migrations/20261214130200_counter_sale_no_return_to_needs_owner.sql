-- S3 open item 14 (docs/archive/audits/s3-freeze-cost-notes.md): a posted services-only till sale has no stock
-- movement, so a direct table write with the service role could set it back to needs_owner, and the owner's approval
-- would then take a new cost (#316). The header guard (20261213152000) allowed posted -> needs_owner whenever the sale
-- had no movement, because that is how post_counter_sale parks a sale it could not post: it inserts the sale posted
-- and, when stock is short, sets it to needs_owner in the same transaction. The step is now allowed only in that
-- transaction: the sale's created_at (default now(), and no step may change it) must equal now(). Every other path
-- is unchanged. Body copied from pg_get_functiondef after 20261213152000 (unchanged since); only that condition is
-- new. No data changes: applies the same way to an empty database and to one with rows.

CREATE OR REPLACE FUNCTION public.trg_guard_document_header_update()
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
    -- S3 open item 14: only in the transaction that wrote the sale (created_at is that transaction's now()), so a
    -- sale posted earlier cannot be set back to needs_owner and repriced at approval.
    ELSIF v_step = 'posted->needs_owner' AND OLD.created_at = pg_catalog.now() AND NOT EXISTS (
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
