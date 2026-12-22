-- #506, #508: the days a store does not deliver or hand over orders, and its optional hours ("slots").
-- Both tables start empty: no closed day, no slot. Written only by the API (owner), read by the functions of
-- the next migrations. New and empty tables: the same on an empty database and on one with rows.
-- Rollback: supabase/rollbacks/20261223090000_delivery_schedule_tables.down.sql
CREATE TABLE public.delivery_closed_days (
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  day date NOT NULL,
  note text CHECK (char_length(btrim(note)) BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT delivery_closed_days_pkey PRIMARY KEY (store_id, day)
);

CREATE TABLE public.delivery_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  is_pickup boolean NOT NULL,
  start_time time(0) NOT NULL,
  end_time time(0) NOT NULL,
  capacity integer CHECK (capacity BETWEEN 1 AND 999),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT delivery_slots_store_id_id_key UNIQUE (store_id, id),
  CONSTRAINT delivery_slots_hours_key UNIQUE (store_id, is_pickup, start_time, end_time),
  CONSTRAINT chk_delivery_slots_hours CHECK (end_time > start_time)
);

ALTER TABLE public.delivery_closed_days ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.delivery_closed_days FROM anon, authenticated, store_api;
GRANT SELECT, INSERT, DELETE ON TABLE public.delivery_closed_days TO store_api;
GRANT ALL ON TABLE public.delivery_closed_days TO service_role;
-- The team reads the closed days through order_marks, which the admin queries from the browser.
GRANT SELECT ON TABLE public.delivery_closed_days TO authenticated;
CREATE POLICY "DeliveryClosedDays: team read" ON public.delivery_closed_days
  FOR SELECT TO authenticated USING ((SELECT public.has_my_permission('orders.view')));
CREATE POLICY store_api_scope ON public.delivery_closed_days
  FOR ALL TO store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.delivery_closed_days AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_delivery_closed_days_guard_store_id BEFORE UPDATE ON public.delivery_closed_days
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_delivery_closed_days_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.delivery_closed_days
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

ALTER TABLE public.delivery_slots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.delivery_slots FROM anon, authenticated, store_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.delivery_slots TO store_api;
GRANT ALL ON TABLE public.delivery_slots TO service_role;
CREATE POLICY store_api_scope ON public.delivery_slots
  FOR ALL TO store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.delivery_slots AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_delivery_slots_guard_store_id BEFORE UPDATE ON public.delivery_slots
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_delivery_slots_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.delivery_slots
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
