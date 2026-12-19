-- A delivery order with no delivery method reached courier_assigned (and delivered) with no courier, so the money it
-- owed could be booked on the wrong courier. guard_order_courier now also raises DL023 for a non-pickup order with no
-- method and no courier when its store has at least one courier. A store with no courier (the owner delivers alone)
-- is unchanged. Source: 20261215140800_order_courier.sql (the latest definition). Function body only: no data changes,
-- so it applies cleanly to an empty database and to one holding orders. Signature, trigger and grants are kept.
CREATE OR REPLACE FUNCTION public.guard_order_courier()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  -- A courier written straight to the row (the owner's own table access) must still be a courier of this store.
  IF NEW.courier_id IS NOT NULL AND NEW.courier_id IS DISTINCT FROM OLD.courier_id
     AND NOT EXISTS (SELECT 1 FROM public.users AS u
                     WHERE u.id = NEW.courier_id AND u.store_id = NEW.store_id AND u.role = 'courier') THEN
    RAISE EXCEPTION 'Not a courier of this store: %', NEW.courier_id USING ERRCODE = 'DL020';
  END IF;
  IF NEW.status = 'courier_assigned'::public.order_status
     AND OLD.status IS DISTINCT FROM NEW.status
     AND NOT NEW.is_pickup
     AND NEW.courier_id IS NULL
     AND (NEW.delivery_method_name IS NOT NULL
          OR EXISTS (SELECT 1 FROM public.users AS u WHERE u.store_id = NEW.store_id AND u.role = 'courier')) THEN
    RAISE EXCEPTION 'Choose a courier for this delivery' USING ERRCODE = 'DL023';
  END IF;
  RETURN NEW;
END;
$function$;
