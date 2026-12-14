-- S4 WP3 (docs/archive/design-notes/s4-stock-flows.md §3, rules §3 count rules, AC 17, AC 20): a stocktake is opened as
-- full or partial, and nobody types its posting date.
--   is_full    a full count lists every tracked item nobody counted as "0 sayilacaq" and sets them to 0 when the
--              owner confirms that list (post_stocktake, 20261214120300). Existing counts stay partial (default).
--   ST081      a draft insert or update that sets posting_date is refused; post_stocktake writes it at posting.
-- A draft made before S4 that already holds a posting date keeps it (an update that leaves it alone passes) and
-- posts at the time it is posted. Applies the same way to an empty database and to one with rows.

ALTER TABLE public.stocktakes ADD COLUMN is_full boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.stocktakes.is_full IS
  'Full count: items with on hand and no count line go to 0 once the owner confirms the list (S4).';

CREATE FUNCTION public.trg_stocktakes_no_typed_posting_date()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.status = 'draft' AND NEW.posting_date IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.posting_date IS DISTINCT FROM OLD.posting_date) THEN
    RAISE EXCEPTION 'A stocktake takes the time it is posted; a posting date cannot be typed'
      USING ERRCODE = 'ST081';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_stocktakes_no_typed_posting_date() FROM PUBLIC, anon, authenticated, store_api;

CREATE TRIGGER trg_stocktakes_no_typed_posting_date
  BEFORE INSERT OR UPDATE OF posting_date ON public.stocktakes
  FOR EACH ROW EXECUTE FUNCTION public.trg_stocktakes_no_typed_posting_date();
