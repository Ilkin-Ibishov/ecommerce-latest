-- #440: read-time list of orders (pending or phone_verified) holding active order_hold reservations.
-- Groups reservations per order (oldest_hold_at, held_units, held_lines).
-- security_invoker = true, server-only (no browser role grants); storeDb scopes by store_id.

CREATE INDEX idx_reservations_active_order_hold
  ON public.reservations USING btree (store_id, created_at, order_item_id)
  WHERE (hold_type = 'order_hold'::text AND status = 'active'::text);

CREATE VIEW public.order_aged_holds WITH (security_invoker = true) AS
SELECT
  o.store_id,
  o.id,
  o.status,
  o.source,
  o.customer_name,
  o.customer_phone,
  o.total_azn,
  o.created_at,
  MIN(r.created_at) AS oldest_hold_at,
  SUM(r.quantity)::numeric(12,3) AS held_units,
  COUNT(r.id)::integer AS held_lines
FROM public.orders AS o
JOIN public.order_items AS oi ON oi.order_id = o.id AND oi.store_id = o.store_id
JOIN public.reservations AS r ON r.order_item_id = oi.id AND r.store_id = o.store_id
WHERE r.hold_type = 'order_hold'
  AND r.status = 'active'
  AND o.status IN ('pending'::public.order_status, 'phone_verified'::public.order_status)
GROUP BY o.store_id, o.id, o.status, o.source, o.customer_name, o.customer_phone, o.total_azn, o.created_at;

REVOKE ALL ON public.order_aged_holds FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.order_aged_holds TO service_role, store_api;
