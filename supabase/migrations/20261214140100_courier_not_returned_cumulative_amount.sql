-- S4 audit fix, finding 3 (docs/archive/audits/claude-s4-stock-flows-audit-orders-till.md): what a courier owes for units
-- not returned adds up to the line total however the owner marks them. Before, each marking owed
-- round(line_total x k / quantity, 2), so 10.00 for 3 units marked one by one owed 9.99 and 0.05 owed 0.06.
-- Now a marking owes the cumulative share less what earlier markings of the line already owe:
--   round(line_total x (units marked before + k) / quantity, 2) - amount owed by earlier markings
-- The first marking is AC 9's formula unchanged; all units of a line marked owe exactly line_total. Waives do not
-- enter the sum (they lower what is owed, not what was charged). Rules §3 [delegated 2026-12-14, S4].
-- mark_courier_units_not_returned: body from 20261214100600; only the amount changes. The line is read after
-- lock_courier_line has locked the order, so two markings of one line cannot both read the same "before".
-- Signature, SECURITY DEFINER and grants unchanged. Function only: applies the same way to an empty database and to
-- one with rows (amounts already recorded stay as they were: events are never changed; a marking after older
-- per-marking amounts that already exceed the share owes 0, never a negative amount).

CREATE OR REPLACE FUNCTION public.mark_courier_units_not_returned(p_item_id uuid, p_quantity integer, p_actor_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_line record;
  v_units_before integer;
  v_owed_before numeric(12,2);
BEGIN
  IF p_quantity IS NULL OR p_quantity < 1 THEN
    RAISE EXCEPTION 'Quantity must be a whole number of at least 1' USING ERRCODE = 'ST018';
  END IF;
  SELECT * INTO v_line FROM public.lock_courier_line(p_item_id, p_actor_id, true);
  IF p_quantity > v_line.outstanding THEN
    RAISE EXCEPTION 'Only % unit(s) of this line are with the courier', v_line.outstanding USING ERRCODE = 'ST072';
  END IF;

  SELECT COALESCE(sum(e.quantity), 0), COALESCE(sum(e.amount), 0) INTO v_units_before, v_owed_before
  FROM public.order_courier_events AS e
  WHERE e.item_id = p_item_id AND e.kind = 'not_returned';

  INSERT INTO public.order_courier_events (store_id, order_id, item_id, kind, quantity, amount, actor_id)
  VALUES (v_line.store_id, v_line.order_id, p_item_id, 'not_returned', p_quantity,
    GREATEST(round(v_line.line_total * (v_units_before + p_quantity) / v_line.line_quantity, 2) - v_owed_before, 0),
    p_actor_id);

  RETURN public.courier_line_balance(p_item_id);
END;
$function$;
