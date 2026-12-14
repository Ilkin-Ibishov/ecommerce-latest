-- S13 gift boxes (rules §11, audit finding 3): a seller's hold on a gift box must be agreed at least at the box's
-- price × quantity (ST137), because picking the hold up at the till is not checked again. The owner may agree a
-- lower price; order holds and assembly holds are not price agreements. New trigger only: the same on an empty
-- database and on one with rows (existing holds are not checked).
CREATE FUNCTION public.trg_reservation_box_price_check()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_price numeric;
  v_role text;
BEGIN
  IF NEW.hold_type IN ('assembly', 'order_hold') THEN
    RETURN NEW;
  END IF;
  SELECT pv.price INTO v_price
  FROM public.product_variants pv JOIN public.products p ON p.id = pv.product_id
  WHERE pv.id = NEW.variant_id AND p.kind = 'bundle';
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;
  SELECT u.role INTO v_role FROM public.users u WHERE u.id = NEW.created_by;
  IF v_role IS DISTINCT FROM 'admin' AND NEW.agreed_price < v_price * NEW.quantity THEN
    RAISE EXCEPTION 'A seller cannot hold a gift box below its price' USING ERRCODE = 'ST137';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_reservation_box_price_check() FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.trg_reservation_box_price_check() TO service_role;

CREATE TRIGGER trg_reservations_box_price_check BEFORE INSERT ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION public.trg_reservation_box_price_check();
