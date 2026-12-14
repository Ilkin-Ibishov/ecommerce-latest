-- S10 (docs/archive/design-notes/s10-delivery.md §1, rules §4): a store's delivery methods, as in dukanim.az. Each has a
-- price, an optional "free over" amount on the goods after discount, optional earliest and latest days, a reach
-- (the whole country, or the cities in delivery_method_cities), a pickup flag, an active switch and a list position.
-- Writes go through save_delivery_method and add_delivery_preset (20261215140400), which validate; the API deletes
-- directly (owner only). Owner reads and changes, the seller reads, as coupons. Both tables start empty, so this
-- applies the same way to an empty database and to one with rows.
CREATE TABLE public.delivery_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  price numeric(10,2) NOT NULL CHECK (price >= 0),
  free_over numeric(10,2) CHECK (free_over IS NULL OR free_over > 0),
  eta_min_days integer CHECK (eta_min_days IS NULL OR eta_min_days BETWEEN 0 AND 60),
  eta_max_days integer CHECK (eta_max_days IS NULL OR eta_max_days BETWEEN 0 AND 60),
  reach_all boolean NOT NULL DEFAULT true,
  is_pickup boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT delivery_methods_store_id_id_key UNIQUE (store_id, id),
  CONSTRAINT chk_delivery_methods_eta CHECK (
    (eta_min_days IS NULL) = (eta_max_days IS NULL) AND (eta_min_days IS NULL OR eta_max_days >= eta_min_days))
);

CREATE INDEX idx_delivery_methods_store_position ON public.delivery_methods (store_id, position);

CREATE TABLE public.delivery_method_cities (
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  method_id uuid NOT NULL,
  city text NOT NULL CONSTRAINT chk_delivery_method_cities_city CHECK (public.is_delivery_city(city)),
  PRIMARY KEY (method_id, city),
  CONSTRAINT delivery_method_cities_method_id_fkey FOREIGN KEY (store_id, method_id)
    REFERENCES public.delivery_methods(store_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_delivery_method_cities_store ON public.delivery_method_cities (store_id, city);

CREATE TRIGGER trg_delivery_methods_updated_at BEFORE UPDATE ON public.delivery_methods
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.delivery_methods ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.delivery_methods FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.delivery_methods TO authenticated;
GRANT SELECT, DELETE ON TABLE public.delivery_methods TO store_api;
GRANT ALL ON TABLE public.delivery_methods TO service_role;
CREATE POLICY "DeliveryMethods: staff and admin read" ON public.delivery_methods
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.users AS u
                 WHERE u.id = (SELECT auth.uid()) AND u.role IN ('admin', 'staff')));
CREATE POLICY store_api_scope ON public.delivery_methods
  FOR ALL TO store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.delivery_methods AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_delivery_methods_guard_store_id BEFORE UPDATE ON public.delivery_methods
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_delivery_methods_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.delivery_methods
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

ALTER TABLE public.delivery_method_cities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.delivery_method_cities FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.delivery_method_cities TO authenticated, store_api;
GRANT ALL ON TABLE public.delivery_method_cities TO service_role;
CREATE POLICY "DeliveryMethodCities: staff and admin read" ON public.delivery_method_cities
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.users AS u
                 WHERE u.id = (SELECT auth.uid()) AND u.role IN ('admin', 'staff')));
CREATE POLICY store_api_scope ON public.delivery_method_cities
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.delivery_method_cities AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_delivery_method_cities_guard_store_id BEFORE UPDATE ON public.delivery_method_cities
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_delivery_method_cities_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.delivery_method_cities
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
