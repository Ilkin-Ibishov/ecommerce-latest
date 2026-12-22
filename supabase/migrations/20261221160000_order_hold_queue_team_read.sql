-- #566: the "orders left without stock" warning (#441) never reached a Stockkeeper or a Cashier. order_hold_queue was
-- security_invoker, so it saw only the reservations, order_items and orders that RBAC v1 (20261221120200) lets the
-- caller read: a Stockkeeper (stock.view, no orders.view or counter.view) read no holds at all, and a Cashier
-- (counter.view, no orders.view) read holds without their order, queued by the hold's own time. The warning then
-- showed "ready" with nothing in it.
--
-- The queue now reads through private.order_hold_queue_rows(), a definer helper in the private schema (as
-- private.public_variant_availability, 20261206150000). It returns the queue's own columns, never a customer, a price
-- or an order's contents, and only:
--   * in the caller's store (default_store_id(): the signed-in user's store; a session without JWT claims, such as a
--     migration or a pgTAP test, the default store; anyone else nothing), and
--   * to a holder of stock.view, counter.view or orders.view (the keys of every screen that shows the warning or the
--     "Stok çatmır" badge), to the server roles store_api and service_role, which read it before this change, or
--     to a session with no JWT claims at all (a direct database connection; claims without a role do not count).
-- RLS on orders, order_items and reservations is unchanged: the new readers still cannot open an order or a hold.
-- held_before now counts every hold of the variant whoever reads it, so the queue is the same for every role.
-- The view keeps its name, columns, types and security_invoker, so order_marks (20261221150100) and the browser
-- reads need no change (a function's result drops typmods, so the view casts them back: 42P16 otherwise).
-- Empty database or existing rows: no row is written; the view reads the same rows.
CREATE FUNCTION private.order_hold_queue_rows()
RETURNS TABLE (reservation_id uuid, variant_id uuid, product_id uuid, order_id uuid, hold_type text,
               quantity numeric, held_before numeric, on_hand numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT r.id,
         r.variant_id,
         pv.product_id,
         oi.order_id,
         r.hold_type,
         r.quantity,
         COALESCE(sum(r.quantity) OVER (
           PARTITION BY r.variant_id
           ORDER BY COALESCE(o.created_at, r.created_at), r.created_at, r.id
           ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
         ), 0),
         pv.on_hand
  FROM public.reservations AS r
  JOIN public.product_variants AS pv ON pv.id = r.variant_id
  LEFT JOIN public.order_items AS oi ON oi.id = r.order_item_id
  LEFT JOIN public.orders AS o ON o.id = oi.order_id
  WHERE r.status = 'active'
    AND pv.track_stock
    AND pv.store_id = (SELECT public.default_store_id())
    AND r.store_id = pv.store_id
    AND ((SELECT nullif(current_setting('request.jwt.claims', true), '') IS NULL)
         OR (SELECT nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
              IN ('store_api', 'service_role')
         OR (SELECT public.has_my_permission('stock.view'))
         OR (SELECT public.has_my_permission('counter.view'))
         OR (SELECT public.has_my_permission('orders.view')))
$$;

REVOKE ALL ON FUNCTION private.order_hold_queue_rows() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.order_hold_queue_rows() TO authenticated, store_api, service_role;
COMMENT ON FUNCTION private.order_hold_queue_rows() IS 'perm:counter.view|orders.view|stock.view';

CREATE OR REPLACE VIEW public.order_hold_queue WITH (security_invoker = true) AS
SELECT q.reservation_id, q.variant_id, q.product_id, q.order_id, q.hold_type,
       q.quantity::numeric(12,3) AS quantity, q.held_before::numeric(12,3) AS held_before,
       q.on_hand::numeric(12,3) AS on_hand
FROM private.order_hold_queue_rows() AS q;
