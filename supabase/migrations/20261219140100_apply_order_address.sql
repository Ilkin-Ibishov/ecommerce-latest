-- #500 (docs/design-notes/delivery-v2-phase-2.md §2.1, §3.2): one internal function copies the address object the
-- placement functions receive (p_address) onto the order, in their transaction, as apply_order_delivery does for city
-- and method. Keys it knows: building, entrance, floor, apartment, landmark. Each value is trimmed and an empty one is
-- stored as NULL; unknown keys are ignored; a NULL or non-object argument changes nothing. The length CHECKs on orders
-- refuse a value over 100 characters (23514). #501 and #502 add keys here instead of new parameters.
-- Internal: no client role executes it. Function only: no data changes.
CREATE FUNCTION public.apply_order_address(p_order uuid, p_address jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF p_address IS NULL OR jsonb_typeof(p_address) <> 'object' THEN
    RETURN;
  END IF;
  UPDATE public.orders AS o
  SET building = NULLIF(btrim(p_address->>'building'), ''),
      entrance = NULLIF(btrim(p_address->>'entrance'), ''),
      floor = NULLIF(btrim(p_address->>'floor'), ''),
      apartment = NULLIF(btrim(p_address->>'apartment'), ''),
      landmark = NULLIF(btrim(p_address->>'landmark'), '')
  WHERE o.id = p_order;
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_order_address(uuid, jsonb) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.apply_order_address(uuid, jsonb) TO service_role;
