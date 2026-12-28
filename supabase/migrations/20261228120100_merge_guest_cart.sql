-- #785: POST /cart/merge writes in one transaction. Before, the route updated and inserted line by line and then
-- deleted the guest rows, so a failure midway followed by a retry doubled quantities.
-- Guest lines of the session are summed per (product, variant), added into the user's matching line or inserted,
-- capped at 99 (MAX_QUANTITY in artifacts/api-server/src/lib/cart-merge.ts), and deleted. Returns the number of
-- guest rows merged; a second call finds none and returns 0.
-- Adds a function only: applies to an empty database and to one with rows.

CREATE FUNCTION public.merge_guest_cart(p_session_id text, p_user_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.current_store_id();
  v_count integer;
BEGIN
  PERFORM public.assert_row_in_store('users', p_user_id);

  -- One merge per user at a time, so two sessions merging together cannot both insert the same line.
  PERFORM 1 FROM public.users AS u WHERE u.id = p_user_id FOR NO KEY UPDATE;

  -- The DELETE locks the guest rows: a concurrent retry waits, then finds them gone.
  WITH guest AS (
    DELETE FROM public.cart_items AS c
    WHERE c.store_id = v_store AND c.session_id = p_session_id AND c.user_id IS NULL
    RETURNING c.product_id, c.variant_id, c.quantity
  ),
  target AS (
    SELECT g.product_id, g.variant_id, sum(g.quantity) AS quantity,
      (SELECT c.id FROM public.cart_items AS c
       WHERE c.store_id = v_store AND c.user_id = p_user_id
         AND c.product_id = g.product_id AND c.variant_id IS NOT DISTINCT FROM g.variant_id
       ORDER BY c.created_at, c.id
       LIMIT 1) AS line_id
    FROM guest AS g
    GROUP BY g.product_id, g.variant_id
  ),
  updated AS (
    UPDATE public.cart_items AS c
    SET quantity = LEAST(c.quantity + t.quantity, 99)
    FROM target AS t
    WHERE c.id = t.line_id
  ),
  inserted AS (
    INSERT INTO public.cart_items (store_id, user_id, product_id, variant_id, quantity)
    SELECT v_store, p_user_id, t.product_id, t.variant_id, LEAST(t.quantity, 99)
    FROM target AS t
    WHERE t.line_id IS NULL
  )
  SELECT count(*) INTO v_count FROM guest;

  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.merge_guest_cart(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.merge_guest_cart(text, uuid) TO service_role, store_api;
