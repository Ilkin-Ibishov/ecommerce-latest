-- S4 audit fix, finding 1 (docs/archive/audits/claude-s4-stock-flows-audit-orders-till.md): units "with the courier" follow
-- what courier assignment actually took out of on hand, not whether the variant tracks stock when the order is
-- cancelled or delivered. Before, record_courier_out filtered on the variant's track_stock at that moment, so an
-- owner who turned tracking off after assignment left the units with no way back and no debt, and one who turned it
-- on let the shop "receive" units that never left on hand.
-- order_items_taken_out(order): each line of the order whose variant has an online_sale movement of this order.
-- assign_order_stock (20261214100210) writes one online_sale per tracked line, and tracking is a property of the
-- variant, so every line of one variant was taken out together; orders placed before S4 took theirs out at placement
-- (decrement_order_stock, same reference). Internal: no client role may execute it.
-- record_courier_out: body from 20261214100230; only the two track_stock tests become "taken out". Signature, owner
-- and grants unchanged. Receiving a unit of a variant that no longer tracks stock is still refused by the movement
-- trigger (ST030); the owner may mark it not returned or turn tracking back on (recorded in s4-stock-flows-notes.md).
-- Functions only: applies the same way to an empty database and to one with rows.

CREATE FUNCTION public.order_items_taken_out(p_order_id uuid)
RETURNS TABLE(item_id uuid, quantity integer)
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT l.item_id, l.quantity
  FROM public.order_item_variants(p_order_id) AS l
  WHERE EXISTS (
    SELECT 1 FROM public.stock_movements AS sm
    WHERE sm.reference_type = 'order' AND sm.reference_id = p_order_id::text
      AND sm.reason = 'online_sale'::public.stock_movement_reason AND sm.variant_id = l.variant_id)
$function$;

REVOKE ALL ON FUNCTION public.order_items_taken_out(uuid) FROM PUBLIC, anon, authenticated, store_api, service_role;

-- p_refused NULL: every unit of every line assignment took out. Otherwise the listed lines: each on the order, taken
-- out at assignment, listed once, with a whole quantity from 1 to the line's quantity (ST071).
CREATE OR REPLACE FUNCTION public.record_courier_out(p_order_id uuid, p_store_id uuid, p_actor_id uuid, p_refused jsonb)
RETURNS integer
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_count integer;
BEGIN
  IF p_refused IS NULL THEN
    INSERT INTO public.order_courier_events (store_id, order_id, item_id, kind, quantity, actor_id)
    SELECT p_store_id, p_order_id, t.item_id, 'out', t.quantity, p_actor_id
    FROM public.order_items_taken_out(p_order_id) AS t
    ORDER BY t.item_id;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
  END IF;

  IF jsonb_typeof(p_refused) IS DISTINCT FROM 'array'
     OR EXISTS (
       SELECT 1
       FROM jsonb_array_elements(p_refused) AS e
       LEFT JOIN public.order_items_taken_out(p_order_id) AS t
         ON jsonb_typeof(e) = 'object' AND t.item_id::text = e->>'item_id'
       WHERE t.item_id IS NULL
          OR CASE WHEN jsonb_typeof(e->'quantity') = 'number'
               THEN (e->'quantity')::numeric <> trunc((e->'quantity')::numeric)
                 OR (e->'quantity')::numeric NOT BETWEEN 1 AND t.quantity
               ELSE true END)
     OR (SELECT count(*) <> count(DISTINCT e->>'item_id') FROM jsonb_array_elements(p_refused) AS e) THEN
    RAISE EXCEPTION 'Refused lines must be lines of order % taken out at courier assignment, each once, with 1 to the line quantity', p_order_id
      USING ERRCODE = 'ST071';
  END IF;

  INSERT INTO public.order_courier_events (store_id, order_id, item_id, kind, quantity, actor_id)
  SELECT p_store_id, p_order_id, t.item_id, 'out', (e->>'quantity')::integer, p_actor_id
  FROM jsonb_array_elements(p_refused) AS e
  JOIN public.order_items_taken_out(p_order_id) AS t ON t.item_id::text = e->>'item_id'
  ORDER BY t.item_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;
