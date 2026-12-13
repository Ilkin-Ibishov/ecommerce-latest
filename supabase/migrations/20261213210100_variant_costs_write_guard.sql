-- S3: variant_costs fills its running state on insert, and its cost columns change only inside the cost
-- functions, which set inventory.cost_write for the length of their own write.
CREATE FUNCTION public.trg_variant_costs_fill()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  NEW.avg_cost := COALESCE(NEW.avg_cost, NEW.cost_price, 0);
  NEW.cost_price := round(NEW.avg_cost, 2);
  -- Units already costed by the trigger engine; movements of the statement being costed are excluded.
  NEW.running_qty := COALESCE((
    SELECT sum(sm.quantity_delta)
    FROM public.stock_movements sm
    JOIN public.stock_movement_costs smc ON smc.movement_id = sm.id
    WHERE sm.variant_id = NEW.variant_id
  ), 0);
  NEW.basis_qty := GREATEST(NEW.running_qty, 0);
  RETURN NEW;
END;
$function$;

CREATE TRIGGER trg_variant_costs_fill
BEFORE INSERT ON public.variant_costs
FOR EACH ROW EXECUTE FUNCTION public.trg_variant_costs_fill();

CREATE FUNCTION public.trg_variant_costs_guard_cost()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF current_setting('inventory.cost_write', true) IS DISTINCT FROM 'on'
     AND (NEW.avg_cost, NEW.cost_price, NEW.opening_cost, NEW.basis_qty, NEW.running_qty,
          NEW.has_unknown_cost_basis, NEW.cost_is_free)
         IS DISTINCT FROM
         (OLD.avg_cost, OLD.cost_price, OLD.opening_cost, OLD.basis_qty, OLD.running_qty,
          OLD.has_unknown_cost_basis, OLD.cost_is_free) THEN
    RAISE EXCEPTION 'Cost of variant % changes only through correct_variant_cost or set_opening_cost', OLD.variant_id
      USING ERRCODE = 'ST062';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER trg_variant_costs_guard_cost
BEFORE UPDATE ON public.variant_costs
FOR EACH ROW EXECUTE FUNCTION public.trg_variant_costs_guard_cost();
