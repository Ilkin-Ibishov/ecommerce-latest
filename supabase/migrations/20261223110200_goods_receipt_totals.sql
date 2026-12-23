-- One read for the list of goods receipts. The API asked for the cost of every line by id in the address, which grows
-- with the invoices on the page.
-- Rollback: supabase/rollbacks/20261223110200_goods_receipt_totals.down.sql

-- Lines, units and invoice amount of the receipts on one page of the list. The API drops the amount without money.view.
CREATE FUNCTION public.goods_receipt_totals(p_receipt_ids uuid[])
RETURNS TABLE (receipt_id uuid, line_count bigint, total_quantity numeric, lines_cost numeric)
LANGUAGE sql STABLE
SET search_path TO ''
AS $function$
  SELECT l.receipt_id, count(*), sum(l.quantity), COALESCE(sum(l.quantity * c.unit_cost), 0)
  FROM public.goods_receipt_lines l
  LEFT JOIN public.goods_receipt_line_costs c ON c.store_id = l.store_id AND c.line_id = l.id
  WHERE l.store_id = (SELECT public.default_store_id()) AND l.receipt_id = ANY (p_receipt_ids)
  GROUP BY l.receipt_id
$function$;
REVOKE ALL ON FUNCTION public.goods_receipt_totals(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.goods_receipt_totals(uuid[]) TO service_role, store_api;
