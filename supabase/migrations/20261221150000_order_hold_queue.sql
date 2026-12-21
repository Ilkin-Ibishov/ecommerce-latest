-- #441: which open orders are still covered by stock. Write-offs, stocktake corrections down and the till's
-- reservation_override may take on hand below the active holds (what was counted outranks what was promised), and
-- until now nothing told staff which orders that left short before courier assignment refused them (ST070).
--
-- One row per active hold on a tracked variant, in the order the units go out: the oldest order first (its
-- placement time; a deposit or cart hold, which has no order, by its own time). held_before is what the holds ahead
-- of it on the same variant already take, so for any on hand N a hold is covered for
-- LEAST(quantity, GREATEST(N - held_before, 0)) units. Read-time only: no row is written and no write path changes.
-- Store scoping copies product_variant_availability (20261217100000): security_invoker, so RLS on reservations,
-- product_variants, order_items and orders applies to the caller, and current_store_id() keeps one store.
-- Empty database: the view is empty. Existing rows: nothing changes; the view reads them.
CREATE VIEW public.order_hold_queue WITH (security_invoker = true) AS
SELECT r.id AS reservation_id,
       r.variant_id,
       pv.product_id,
       oi.order_id,
       r.hold_type,
       r.quantity,
       COALESCE(sum(r.quantity) OVER (
         PARTITION BY r.variant_id
         ORDER BY COALESCE(o.created_at, r.created_at), r.created_at, r.id
         ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
       ), 0)::numeric(12,3) AS held_before,
       pv.on_hand
FROM public.reservations AS r
JOIN public.product_variants AS pv ON pv.id = r.variant_id
LEFT JOIN public.order_items AS oi ON oi.id = r.order_item_id
LEFT JOIN public.orders AS o ON o.id = oi.order_id
WHERE r.status = 'active'
  AND pv.track_stock
  AND (pv.store_id = (SELECT public.current_store_id()) OR (SELECT public.current_store_id()) IS NULL);

GRANT SELECT ON public.order_hold_queue TO authenticated, store_api, service_role;
