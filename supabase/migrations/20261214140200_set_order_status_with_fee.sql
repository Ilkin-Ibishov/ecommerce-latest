-- S4 audit fix, finding 6 (docs/archive/audits/claude-s4-stock-flows-audit-orders-till.md): one PATCH that sets the delivery
-- fee and moves the order on (for example to courier_assigned) ran two RPCs in two transactions, so a refused
-- assignment (ST070 short on hand) left the new fee and total saved although the answer said the step failed (AC 5:
-- "nothing changes"). set_order_status_with_fee runs set_order_delivery_fee (20261208160000) and set_order_status
-- (20261214100500) in one transaction: any refusal of either rolls both back, the fee's audit row included.
-- The fee goes first, as the API did before: courier_assigned needs a fee (ST053), and delivered, cancelled and
-- refused_at_delivery close the fee (ST051). Lock order: the order row (the fee function locks it, set_order_status
-- locks it again in the same transaction), then what set_order_status locks.
-- SECURITY DEFINER like set_order_status; the order must be in the caller's store before anything is read (AR-18);
-- executable by store_api and service_role only. Function only: applies the same way to an empty database and to
-- one with rows.

CREATE FUNCTION public.set_order_status_with_fee(
  p_order uuid,
  p_status public.order_status,
  p_actor uuid,
  p_fee numeric,
  p_refused jsonb DEFAULT NULL
)
 RETURNS TABLE(old_fee numeric, new_fee numeric, old_status text, new_status text, delivery_fee_azn numeric,
   total_azn numeric, restocked_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_fee record;
  v_status record;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required for order status change' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);

  SELECT f.old_fee, f.new_fee INTO v_fee
  FROM public.set_order_delivery_fee(p_actor, p_order, p_fee) AS f;
  SELECT s.old_status, s.new_status, s.delivery_fee_azn, s.total_azn, s.restocked_count INTO v_status
  FROM public.set_order_status(p_order, p_status, p_actor, p_refused) AS s;

  old_fee := v_fee.old_fee;
  new_fee := v_fee.new_fee;
  old_status := v_status.old_status;
  new_status := v_status.new_status;
  delivery_fee_azn := v_status.delivery_fee_azn;
  total_azn := v_status.total_azn;
  restocked_count := v_status.restocked_count;
  RETURN NEXT;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_order_status_with_fee(uuid, public.order_status, uuid, numeric, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_order_status_with_fee(uuid, public.order_status, uuid, numeric, jsonb)
  TO service_role, store_api;
