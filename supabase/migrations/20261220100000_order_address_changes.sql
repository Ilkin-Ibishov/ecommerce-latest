-- #504 (docs/design-notes/delivery-v2-phase-2.md §2, spec 12.2 FR-21, FR-22, audit AU-01, AU-02): the delivery address
-- can change after the order is placed, and every change is kept with its old and new values.
--   order_address_changes: one row per change: who (kind staff, owner or courier), why (a reason, required for the
--     owner after dispatch), and the address, details and pin before and after. Written only by the functions in the
--     next migration; staff and the owner read it.
--   orders.address_changed_at: when the address last changed, so the courier's screen can say so.
--   address_source courier_fix: a pin the courier corrected on site; the customer's original stays in the change row.
-- Applies to an empty database and to one with orders: existing orders keep address_changed_at NULL.
ALTER TABLE public.orders
  ADD COLUMN address_changed_at timestamptz,
  DROP CONSTRAINT chk_orders_address_source,
  DROP CONSTRAINT chk_orders_location_source,
  ADD CONSTRAINT chk_orders_address_source CHECK (address_source IN ('text', 'autocomplete', 'pin', 'courier_fix')),
  ADD CONSTRAINT chk_orders_location_source
    CHECK (delivery_lat IS NULL OR address_source IN ('autocomplete', 'pin', 'courier_fix'));

CREATE TABLE public.order_address_changes (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  order_id uuid NOT NULL,
  changed_by uuid,
  kind text NOT NULL,
  reason text,
  old_value jsonb NOT NULL,
  new_value jsonb NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_address_changes_order_id_fkey FOREIGN KEY (store_id, order_id)
    REFERENCES public.orders(store_id, id) ON DELETE CASCADE,
  CONSTRAINT chk_order_address_changes_kind CHECK (kind IN ('staff', 'owner', 'courier')),
  CONSTRAINT chk_order_address_changes_reason_len CHECK (char_length(reason) BETWEEN 1 AND 500)
);

CREATE INDEX order_address_changes_order_idx ON public.order_address_changes (store_id, order_id, changed_at);

ALTER TABLE public.order_address_changes ENABLE ROW LEVEL SECURITY;
SELECT public.add_store_isolation('public.order_address_changes');
REVOKE INSERT, UPDATE, DELETE ON TABLE public.order_address_changes FROM store_api;

-- Staff and the owner read the history on the order page, like the status history.
CREATE POLICY "OrderAddressChanges: staff and admin read" ON public.order_address_changes
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.users AS u
                 WHERE u.id = (SELECT auth.uid()) AND u.role IN ('admin', 'staff')));
GRANT SELECT ON TABLE public.order_address_changes TO authenticated;

CREATE TRIGGER trg_order_address_changes_guard_store_id BEFORE UPDATE ON public.order_address_changes
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_order_address_changes_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.order_address_changes
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
