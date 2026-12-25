-- #658: what a status change checks, in the database so every caller (single, bulk, a hand-sent request) meets it.
-- BEFORE UPDATE OF status on products (trg_products_zz_status, named to run after trg_products_store_api_guard):
--   * any change stamps status_changed_at;
--   * archiving a product whose variant is a part of a gift box that is not archived is refused (ST217), naming
--     the boxes in DETAIL (decision 3 on #658), so a box on sale never loses a part;
--   * archiving a gift box with an open assembly batch is refused (ST218) until the batch is closed or cancelled;
--   * restoring to active a product that has no stock takes a plan slot again (rule 07), so it meets the same limit
--     as a new product (ST152, same lock as trg_enforce_product_plan_limit). A product with stock already counts.
-- Archiving is allowed with stock on hand and with open holds (decision 2); the API asks the owner first.
-- No data changes: the same on an empty database and on one with rows.
-- Rollback: supabase/rollbacks/20261224140300_products_status_change_rules.down.sql
CREATE FUNCTION public.trg_product_status_change() RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
AS $function$
DECLARE
  v_boxes text;
  v_limit integer;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  NEW.status_changed_at := now();

  IF NEW.status = 'archived' THEN
    SELECT string_agg(DISTINCT COALESCE(
             (SELECT t.title FROM public.product_translations t
              WHERE t.store_id = bx.store_id AND t.product_id = bx.id
              ORDER BY (t.lang_code = 'az') DESC, t.lang_code LIMIT 1), bx.slug), ', ')
    INTO v_boxes
    FROM public.bundle_parts bp
    JOIN public.product_variants pv ON pv.store_id = bp.store_id AND pv.id = bp.variant_id
    JOIN public.products bx ON bx.store_id = bp.store_id AND bx.id = bp.box_product_id
    WHERE bp.store_id = NEW.store_id AND pv.product_id = NEW.id AND bx.id <> NEW.id AND bx.status <> 'archived';
    IF v_boxes IS NOT NULL THEN
      RAISE EXCEPTION 'Product % is a part of a gift box on sale', NEW.id USING ERRCODE = 'ST217', DETAIL = v_boxes;
    END IF;
    IF EXISTS (SELECT 1 FROM public.assembly_batches b
               WHERE b.store_id = NEW.store_id AND b.box_product_id = NEW.id AND b.status = 'open') THEN
      RAISE EXCEPTION 'Gift box % has an open assembly batch', NEW.id USING ERRCODE = 'ST218';
    END IF;
  ELSIF NEW.status = 'active'
        AND NOT EXISTS (SELECT 1 FROM public.product_variants v
                        WHERE v.store_id = NEW.store_id AND v.product_id = NEW.id AND v.on_hand > 0) THEN
    SELECT l.products INTO v_limit FROM public.store_plan_limits l WHERE l.store_id = NEW.store_id;
    IF v_limit IS NOT NULL THEN
      PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('plan_limit:products:' || NEW.store_id::text, 0));
      IF public.plan_product_count(NEW.store_id) >= v_limit THEN
        RAISE EXCEPTION 'plan_limit_reached' USING ERRCODE = 'ST152', DETAIL = 'products';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_product_status_change() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_products_zz_status
  BEFORE UPDATE OF status ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_product_status_change();
