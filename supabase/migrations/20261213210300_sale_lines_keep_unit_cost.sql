-- S3: each counter sale line and order line keeps the unit cost it was sold at (rules §2, §6).
-- The cost is the variant's average when the line is written; a value sent by the caller is ignored,
-- and a kept cost never changes.
ALTER TABLE public.counter_sale_lines ADD COLUMN unit_cost numeric(12,4);
ALTER TABLE public.order_items ADD COLUMN unit_cost numeric(12,4);

-- Existing lines: the cost row of their own sale movement, else the variant's cost today.
ALTER TABLE public.counter_sale_lines DISABLE TRIGGER counter_sale_lines_guard_change;
UPDATE public.counter_sale_lines csl
SET unit_cost = COALESCE((
  SELECT smc.unit_cost
  FROM public.stock_movements sm
  JOIN public.stock_movement_costs smc ON smc.movement_id = sm.id
  WHERE sm.transaction_id = csl.sale_id AND sm.variant_id = csl.variant_id AND sm.quantity_delta < 0
  ORDER BY sm.created_at, sm.id
  LIMIT 1
), (SELECT COALESCE(vc.avg_cost, vc.cost_price) FROM public.variant_costs vc WHERE vc.variant_id = csl.variant_id));


UPDATE public.order_items oi
SET unit_cost = COALESCE((
  SELECT smc.unit_cost
  FROM public.stock_movements sm
  JOIN public.stock_movement_costs smc ON smc.movement_id = sm.id
  WHERE sm.reference_type = 'order' AND sm.reference_id = oi.order_id::text
    AND sm.variant_id = oi.variant_id AND sm.quantity_delta < 0
  ORDER BY sm.created_at, sm.id
  LIMIT 1
), (SELECT COALESCE(vc.avg_cost, vc.cost_price) FROM public.variant_costs vc WHERE vc.variant_id = oi.variant_id))
WHERE oi.variant_id IS NOT NULL;
ALTER TABLE public.counter_sale_lines ENABLE TRIGGER counter_sale_lines_guard_change;

CREATE FUNCTION public.trg_sale_line_keep_cost()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.unit_cost := (SELECT COALESCE(vc.avg_cost, vc.cost_price) FROM public.variant_costs vc WHERE vc.variant_id = NEW.variant_id);
  ELSIF NEW.unit_cost IS DISTINCT FROM OLD.unit_cost THEN
    RAISE EXCEPTION 'The unit cost kept on a sale line never changes' USING ERRCODE = 'ST062';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_sale_line_keep_cost() FROM PUBLIC, anon, authenticated, store_api;

-- The name sorts before counter_sale_lines_guard_change, so a cost change reports ST062.
CREATE TRIGGER counter_sale_lines_cost_keep
BEFORE INSERT OR UPDATE ON public.counter_sale_lines
FOR EACH ROW EXECUTE FUNCTION public.trg_sale_line_keep_cost();

CREATE TRIGGER trg_order_items_cost_keep
BEFORE INSERT OR UPDATE ON public.order_items
FOR EACH ROW EXECUTE FUNCTION public.trg_sale_line_keep_cost();
