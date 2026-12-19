-- #492 (docs/design-notes/delivery-v2-phase-1.md §3.2, §3.5 step 3): the method's kind, copied onto the order with its
-- name and pickup flag, so a later change to the method never changes an order.
--   delivery_kind is null for an order with no method (placed before S10); chk_orders_delivery_kind_pickup keeps it
--   in step with the order's own is_pickup.
-- Backfill: every order with a method name gets the kind its own pickup flag implies (pickup or own_courier), which is
-- what those orders mean today. Orders without a method stay null. The orders updated_at trigger is held off for the
-- backfill. An empty database has no rows.
ALTER TABLE public.orders ADD COLUMN delivery_kind text;

ALTER TABLE public.orders DISABLE TRIGGER trg_orders_updated_at;
UPDATE public.orders AS o
SET delivery_kind = CASE WHEN o.is_pickup THEN 'pickup' ELSE 'own_courier' END
WHERE o.delivery_method_name IS NOT NULL;
ALTER TABLE public.orders ENABLE TRIGGER trg_orders_updated_at;

ALTER TABLE public.orders
  ADD CONSTRAINT chk_orders_delivery_kind CHECK (
    delivery_kind IS NULL OR delivery_kind = ANY (ARRAY['own_courier', 'external', 'post', 'pickup'])),
  ADD CONSTRAINT chk_orders_delivery_kind_pickup CHECK (delivery_kind IS NULL OR is_pickup = (delivery_kind = 'pickup'));
