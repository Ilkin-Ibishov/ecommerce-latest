-- #652 (owner, Kim nə etdi audit 2026-12-24): every log line keeps a readable name for what it changed, saved when
-- the line is written, so it stays readable after the product, supplier or person is renamed or deleted.
-- audit_entity_label(entity, id) gives the name of one row (product title in az or the first language, order
-- "#2C83C2CB", supplier, category, brand, coupon, banner, receipt and stocktake numbers, staff and role names).
-- A BEFORE INSERT trigger on audit_log adds changes.label when the writer gave none, and adds the name of each
-- person a line refers to by id (courier_id → courier_name, carrier_id, cashier_id, the reassign from/to pair), so
-- every writer gets names: routes and the database functions alike. A delete route reads the label before it
-- deletes and passes it in, because the row is gone by the time the line is written.
-- The trigger never refuses a line: a failed lookup leaves the line as the writer sent it.
-- Applies to an empty database and to one with rows: a function and a trigger, old lines are not changed (the page
-- shows the type label for them, as before).
-- Rollback: supabase/rollbacks/20261224100000_audit_log_labels.down.sql

CREATE FUNCTION public.audit_entity_label_in(p_store uuid, p_entity text, p_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT CASE p_entity
    WHEN 'product' THEN (
      SELECT pt.title FROM public.product_translations pt
      WHERE pt.store_id = p_store AND pt.product_id = p_id
      ORDER BY (pt.lang_code = 'az') DESC, pt.lang_code LIMIT 1)
    WHEN 'product_variant' THEN (
      SELECT concat_ws(' · ',
               (SELECT pt.title FROM public.product_translations pt
                WHERE pt.store_id = p_store AND pt.product_id = pv.product_id
                ORDER BY (pt.lang_code = 'az') DESC, pt.lang_code LIMIT 1),
               NULLIF(pv.sku, ''))
      FROM public.product_variants pv WHERE pv.store_id = p_store AND pv.id = p_id)
    WHEN 'order' THEN (
      SELECT '#' || upper(left(o.id::text, 8)) FROM public.orders o WHERE o.store_id = p_store AND o.id = p_id)
    WHEN 'supplier' THEN (SELECT s.name FROM public.suppliers s WHERE s.store_id = p_store AND s.id = p_id)
    WHEN 'category' THEN (
      SELECT ct.title FROM public.category_translations ct
      WHERE ct.store_id = p_store AND ct.category_id = p_id
      ORDER BY (ct.lang_code = 'az') DESC, ct.lang_code LIMIT 1)
    WHEN 'brand' THEN (SELECT b.name FROM public.brand_entries b WHERE b.store_id = p_store AND b.id = p_id)
    WHEN 'coupon' THEN (SELECT c.code FROM public.coupons c WHERE c.store_id = p_store AND c.id = p_id)
    WHEN 'banner' THEN (SELECT b.title FROM public.banners b WHERE b.store_id = p_store AND b.id = p_id)
    WHEN 'goods_receipt' THEN (
      SELECT g.receipt_number FROM public.goods_receipts g WHERE g.store_id = p_store AND g.id = p_id)
    WHEN 'goods_receipt_line' THEN (
      SELECT concat_ws(' · ', g.receipt_number, public.audit_entity_label_in(p_store, 'product_variant', l.variant_id))
      FROM public.goods_receipt_lines l
      JOIN public.goods_receipts g ON g.id = l.receipt_id AND g.store_id = l.store_id
      WHERE l.store_id = p_store AND l.id = p_id)
    WHEN 'stocktake' THEN (
      SELECT concat_ws(' · ', s.stocktake_number, NULLIF(s.title, ''))
      FROM public.stocktakes s WHERE s.store_id = p_store AND s.id = p_id)
    WHEN 'counter_sale' THEN (
      SELECT '#' || cs.sale_number::text FROM public.counter_sales cs WHERE cs.store_id = p_store AND cs.id = p_id)
    WHEN 'reservation' THEN (
      SELECT r.reservation_number FROM public.reservations r WHERE r.store_id = p_store AND r.id = p_id)
    WHEN 'delivery_method' THEN (
      SELECT d.name FROM public.delivery_methods d WHERE d.store_id = p_store AND d.id = p_id)
    WHEN 'user' THEN (SELECT u.full_name FROM public.users u WHERE u.store_id = p_store AND u.id = p_id)
    WHEN 'store_role' THEN (SELECT r.name FROM public.store_roles r WHERE r.store_id = p_store AND r.id = p_id)
    ELSE NULL
  END
$$;

-- For the API: the name of a row in the request's own store, read by a delete route before it deletes.
CREATE FUNCTION public.audit_entity_label(p_entity text, p_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT public.audit_entity_label_in(public.default_store_id(), p_entity, p_id)
$$;

CREATE FUNCTION public.audit_log_fill_labels()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_label text;
  v_key text;
  v_name_key text;
  v_id text;
  v_name text;
  v_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
BEGIN
  IF jsonb_typeof(NEW.changes) IS DISTINCT FROM 'object' THEN
    RETURN NEW;
  END IF;
  BEGIN
    IF NEW.entity_id IS NOT NULL AND NOT (NEW.changes ? 'label') THEN
      v_label := public.audit_entity_label_in(NEW.store_id, NEW.entity, NEW.entity_id);
      IF v_label IS NOT NULL AND v_label <> '' THEN
        NEW.changes := NEW.changes || jsonb_build_object('label', v_label);
      END IF;
    END IF;
    FOREACH v_key IN ARRAY ARRAY['courier_id', 'old_courier_id', 'carrier_id', 'old_carrier_id', 'cashier_id',
                                 'from', 'to'] LOOP
      -- 'from' and 'to' are people only on a courier reassign line.
      CONTINUE WHEN v_key IN ('from', 'to') AND NEW.action <> 'reassign_order_carrier';
      v_name_key := regexp_replace(v_key, '_id$', '') || '_name';
      CONTINUE WHEN NEW.changes ? v_name_key OR jsonb_typeof(NEW.changes -> v_key) IS DISTINCT FROM 'string';
      v_id := NEW.changes ->> v_key;
      CONTINUE WHEN v_id !~ v_uuid;
      SELECT u.full_name INTO v_name FROM public.users u WHERE u.store_id = NEW.store_id AND u.id = v_id::uuid;
      IF v_name IS NOT NULL AND v_name <> '' THEN
        NEW.changes := NEW.changes || jsonb_build_object(v_name_key, v_name);
      END IF;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    -- A name is a convenience; the line itself must still be written.
    RAISE WARNING 'audit_log_fill_labels: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;

CREATE TRIGGER audit_log_fill_labels
  BEFORE INSERT ON public.audit_log
  FOR EACH ROW EXECUTE FUNCTION public.audit_log_fill_labels();

REVOKE ALL ON FUNCTION public.audit_entity_label_in(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.audit_entity_label(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.audit_log_fill_labels() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.audit_entity_label_in(uuid, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.audit_entity_label(text, uuid) TO service_role, store_api;
