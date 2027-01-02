-- #959 (docs/design-notes/earn-02.md): a posted or held till sale may change seller_id and nothing else.
-- Latest guard: 20261214130200_counter_sale_no_return_to_needs_owner.sql. Other allowed steps stay.
-- Applies to an empty database and to one with rows: function only.
-- Rollback: supabase/rollbacks/20270102131100_counter_sale_seller_change_guard.down.sql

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
    ELSIF v_step = 'posted->needs_owner' AND OLD.created_at = pg_catalog.now() AND NOT EXISTS (
      SELECT 1 FROM public.stock_movements AS sm
      WHERE sm.reference_type = 'counter_sale' AND sm.reference_id = OLD.id::text
    ) THEN
      v_allowed := ARRAY['status', 'needs_owner_reason'];
    ELSIF v_step IN ('posted->posted', 'needs_owner->needs_owner') THEN
      v_allowed := ARRAY['seller_id'];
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
