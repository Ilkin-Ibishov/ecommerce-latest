-- S9 (rules §4, design note §2): an order whose total went up after the customer confirmed is not handed to a
-- courier until the customer confirms the new total by phone (an answered call clears reconfirm_total). Covers
-- set_order_status and set_order_status_with_fee, which both write orders.status.
CREATE FUNCTION public.guard_order_reconfirm()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.status = 'courier_assigned'::public.order_status
     AND OLD.status IS DISTINCT FROM NEW.status
     AND NEW.reconfirm_total IS NOT NULL THEN
    RAISE EXCEPTION 'The customer has not confirmed the new total % yet', NEW.reconfirm_total USING ERRCODE = 'OR008';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_order_reconfirm() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_orders_reconfirm_guard
  BEFORE UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_order_reconfirm();
