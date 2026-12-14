-- S10 (docs/archive/design-notes/s10-delivery.md §1, rules §4): the delivery an order was placed with, copied so that a later
-- change or delete of the method never changes the order, and the courier who carries it.
--   city                  a name from delivery_cities()
--   delivery_method_id    the method (cleared if the method is deleted; the copy below stays)
--   delivery_method_name  the method's name when it was chosen
--   is_pickup             the method is collection from the shop (no courier; courier_assigned reads "ready")
--   courier_id            the staff member with the courier role who carries it (assign_order_courier)
--   courier_note          the courier's own note on the delivery
-- Nullable columns plus a defaulted flag: existing orders keep null (placed before S10) and is_pickup false, so this
-- applies the same way to an empty database and to one with rows.
ALTER TABLE public.orders
  ADD COLUMN city text CONSTRAINT chk_orders_city CHECK (city IS NULL OR public.is_delivery_city(city)),
  ADD COLUMN delivery_method_id uuid,
  ADD COLUMN delivery_method_name text,
  ADD COLUMN is_pickup boolean NOT NULL DEFAULT false,
  ADD COLUMN courier_id uuid,
  ADD COLUMN courier_note text CHECK (courier_note IS NULL OR char_length(courier_note) <= 500);

ALTER TABLE public.orders
  ADD CONSTRAINT orders_delivery_method_id_fkey FOREIGN KEY (store_id, delivery_method_id)
    REFERENCES public.delivery_methods(store_id, id) ON DELETE SET NULL (delivery_method_id),
  ADD CONSTRAINT orders_courier_id_fkey FOREIGN KEY (store_id, courier_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT chk_orders_method_name CHECK (delivery_method_id IS NULL OR delivery_method_name IS NOT NULL);

CREATE INDEX idx_orders_courier ON public.orders (store_id, courier_id) WHERE courier_id IS NOT NULL;
CREATE INDEX idx_orders_delivery_method ON public.orders (store_id, delivery_method_id) WHERE delivery_method_id IS NOT NULL;
