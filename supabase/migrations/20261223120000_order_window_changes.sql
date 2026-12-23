-- #614: agreed delivery window history and hour-order guard on public.orders.
--   orders: check that delivery_slot_end is strictly after delivery_slot_start when set.
--   order_window_changes: append-only table recording every set/change of an order's agreed day and hours.
-- Applies cleanly to an empty database and to one with existing orders (existing rows keep their values; NULL passes).
-- Rollback: supabase/rollbacks/20261223120000_order_window_changes.down.sql
ALTER TABLE public.orders
  ADD CONSTRAINT chk_orders_slot_order CHECK (
    delivery_slot_start IS NULL OR delivery_slot_end > delivery_slot_start
  );

CREATE TABLE public.order_window_changes (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  order_id uuid NOT NULL,
  changed_by uuid,
  old_value jsonb NOT NULL,
  new_value jsonb NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_window_changes_order_id_fkey FOREIGN KEY (store_id, order_id)
    REFERENCES public.orders(store_id, id) ON DELETE CASCADE
);

CREATE INDEX order_window_changes_order_idx ON public.order_window_changes (store_id, order_id, changed_at);

ALTER TABLE public.order_window_changes ENABLE ROW LEVEL SECURITY;
SELECT public.add_store_isolation('public.order_window_changes');
REVOKE ALL ON TABLE public.order_window_changes FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.order_window_changes TO authenticated, store_api;
GRANT ALL ON TABLE public.order_window_changes TO service_role;

CREATE POLICY "OrderWindowChanges: team read" ON public.order_window_changes
  FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('orders.view')));

CREATE POLICY store_api_scope ON public.order_window_changes
  FOR SELECT TO store_api
  USING (store_id = (SELECT public.current_store_id()));

CREATE TRIGGER trg_order_window_changes_guard_store_id BEFORE UPDATE ON public.order_window_changes
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_order_window_changes_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.order_window_changes
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
