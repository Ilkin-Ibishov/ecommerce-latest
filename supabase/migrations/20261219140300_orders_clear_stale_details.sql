-- #500 review (auditor finding 1): building, entrance, floor, apartment and landmark belong to one address. When
-- staff change an order's text address (edit_order) or move it to a pickup method, the old details would still show to
-- staff and the courier and send the courier to the wrong door. This trigger clears them in that same update. Staff
-- enter details again after an address change once #504 adds editing; until then the courier asks, as before #500.
-- A placement is not affected: apply_order_delivery sets is_pickup again without changing it, and the address text
-- is not touched after the details are copied. Function and trigger only: no data changes.
CREATE FUNCTION public.orders_clear_stale_details()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.delivery_address IS DISTINCT FROM OLD.delivery_address OR (NEW.is_pickup AND NOT OLD.is_pickup) THEN
    NEW.building := NULL;
    NEW.entrance := NULL;
    NEW.floor := NULL;
    NEW.apartment := NULL;
    NEW.landmark := NULL;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.orders_clear_stale_details() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_orders_clear_stale_details BEFORE UPDATE OF delivery_address, is_pickup ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_clear_stale_details();
