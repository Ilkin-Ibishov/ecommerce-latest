-- #715: the audit log names an order by its number ("#1001") instead of the first 8 characters of its id. Only the
-- 'order' branch of audit_entity_label_in changes; the rest is copied from 20261224100000_audit_log_labels.sql, its
-- latest definition, with the same signature, SECURITY DEFINER setting and grants (CREATE OR REPLACE keeps them).
-- Applies to an empty database and to one with rows: a function body only.
-- Rollback: supabase/rollbacks/20261225120100_audit_order_label_number.down.sql

CREATE OR REPLACE FUNCTION public.audit_entity_label_in(p_store uuid, p_entity text, p_id uuid)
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
      SELECT '#' || o.order_number::text FROM public.orders o WHERE o.store_id = p_store AND o.id = p_id)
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
