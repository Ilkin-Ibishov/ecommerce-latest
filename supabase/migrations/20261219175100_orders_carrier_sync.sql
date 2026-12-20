-- #494: courier_id and carrier_user_id stay in step during the transition. A courier written to courier_id (by
-- assign_order_courier, trg_users_courier_left or the owner's own table access) becomes the carrier; taking the courier
-- off takes them off as the carrier too, unless the same statement names another carrier. assign_order_carrier writes
-- both columns itself.
-- The courier guard (DL020, DL023) now also runs when only the carrier changes. No rows change.
CREATE FUNCTION public.trg_orders_carrier_sync()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.courier_id IS NOT NULL AND NEW.carrier_user_id IS NULL THEN
      NEW.carrier_user_id := NEW.courier_id;
    END IF;
  ELSIF NEW.courier_id IS DISTINCT FROM OLD.courier_id
        AND NEW.carrier_user_id IS NOT DISTINCT FROM OLD.carrier_user_id THEN
    IF NEW.courier_id IS NOT NULL THEN
      NEW.carrier_user_id := NEW.courier_id;
    ELSIF OLD.carrier_user_id IS NOT DISTINCT FROM OLD.courier_id THEN
      NEW.carrier_user_id := NULL;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_orders_carrier_sync() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_orders_carrier_sync
  BEFORE INSERT OR UPDATE OF courier_id ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.trg_orders_carrier_sync();

DROP TRIGGER trg_orders_courier_guard ON public.orders;
CREATE TRIGGER trg_orders_courier_guard
  BEFORE UPDATE OF status, courier_id, carrier_user_id ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_order_courier();
