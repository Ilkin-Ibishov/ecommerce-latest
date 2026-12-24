-- Two reads for a goods receipt's page. Both return purchase costs, so the API calls them only for money.view.
-- Rollback: supabase/rollbacks/20261223100100_receipt_cost_reads.down.sql

-- The invoice cost of each item on its newest confirmed receipt. A reversed receipt does not count.
CREATE FUNCTION public.last_purchase_costs(p_variant_ids uuid[])
RETURNS TABLE (variant_id uuid, unit_cost numeric, posted_at timestamptz)
LANGUAGE sql STABLE
SET search_path TO ''
AS $function$
  SELECT DISTINCT ON (l.variant_id) l.variant_id, c.unit_cost, COALESCE(r.posted_at, r.posting_date)
  FROM public.goods_receipt_lines l
  JOIN public.goods_receipts r ON r.store_id = l.store_id AND r.id = l.receipt_id AND r.status = 'posted'
  JOIN public.goods_receipt_line_costs c ON c.store_id = l.store_id AND c.line_id = l.id
  WHERE l.store_id = (SELECT public.default_store_id()) AND l.variant_id = ANY (p_variant_ids)
  ORDER BY l.variant_id, COALESCE(r.posted_at, r.posting_date) DESC, r.id, l.sort_order DESC, l.id
$function$;
REVOKE ALL ON FUNCTION public.last_purchase_costs(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.last_purchase_costs(uuid[]) TO service_role, store_api;

-- What one unit of each line cost with its share of the extra costs, as frozen when the receipt was confirmed.
CREATE FUNCTION public.receipt_landed_costs(p_receipt_id uuid)
RETURNS TABLE (line_id uuid, landed_unit_cost numeric)
LANGUAGE sql STABLE
SET search_path TO ''
AS $function$
  SELECT l.id, c.unit_cost
  FROM public.goods_receipt_lines l
  JOIN public.stock_movements m ON m.store_id = l.store_id AND m.variant_id = l.variant_id
    AND m.reference_type = 'goods_receipt_line' AND m.reference_id = l.id::text AND m.reason = 'goods_receipt'
  JOIN public.stock_movement_costs c ON c.store_id = m.store_id AND c.movement_id = m.id
  WHERE l.store_id = (SELECT public.default_store_id()) AND l.receipt_id = p_receipt_id
$function$;
REVOKE ALL ON FUNCTION public.receipt_landed_costs(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.receipt_landed_costs(uuid) TO service_role, store_api;
