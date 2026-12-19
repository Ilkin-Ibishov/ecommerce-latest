-- #492 (docs/design-notes/delivery-v2-phase-1.md §3.3): a method's kind cannot change while it has an open order
-- (DL043). Its open orders were placed under the old kind and #494/#495 decide who carries them by it; closed orders
-- keep their own copy (orders.delivery_kind), so once they are all closed the change is safe. Open means any status
-- but delivered, refused_at_delivery and cancelled, so the rule keeps holding when #493 adds statuses.
-- Name, price, cities and the active switch stay editable, as today. A function and a trigger only: no data changes.
CREATE FUNCTION public.guard_delivery_method_kind()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.kind IS DISTINCT FROM OLD.kind
     AND EXISTS (SELECT 1 FROM public.orders AS o
                 WHERE o.store_id = OLD.store_id
                   AND o.delivery_method_id = OLD.id
                   AND o.status <> ALL (ARRAY['delivered', 'refused_at_delivery', 'cancelled']::public.order_status[])) THEN
    RAISE EXCEPTION 'This delivery method has open orders, so its kind cannot change' USING ERRCODE = 'DL043';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_delivery_method_kind() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_delivery_methods_kind_lock
  BEFORE UPDATE OF kind ON public.delivery_methods
  FOR EACH ROW EXECUTE FUNCTION public.guard_delivery_method_kind();
