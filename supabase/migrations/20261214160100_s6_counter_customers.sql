-- S6 till payments (design note §1.3, rules §5 credit sale): a till customer is a name and a phone, one per phone per
-- store, with an optional own debt limit (NULL = the store default in counter_settings). Debt sales link to it
-- (counter_sales.customer_id). Written only through the API (service role); clients read nothing but the owner,
-- as order_courier_events (20261214100230). Starts empty: the same on an empty database and on one with rows.
CREATE TABLE public.counter_customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  name text NOT NULL,
  phone text NOT NULL,
  debt_limit numeric(12,2),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_counter_customers_name CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
  CONSTRAINT chk_counter_customers_phone CHECK (phone ~ '^\+?[0-9]{7,15}$'),
  CONSTRAINT chk_counter_customers_debt_limit CHECK (debt_limit IS NULL OR debt_limit >= 0),
  CONSTRAINT counter_customers_store_phone_key UNIQUE (store_id, phone),
  CONSTRAINT counter_customers_store_id_id_key UNIQUE (store_id, id),
  CONSTRAINT counter_customers_created_by_fkey FOREIGN KEY (store_id, created_by)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_counter_customers_store_name ON public.counter_customers (store_id, lower(name));
CREATE INDEX idx_counter_customers_created_by ON public.counter_customers (store_id, created_by);

ALTER TABLE public.counter_customers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.counter_customers FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.counter_customers TO authenticated, store_api;
GRANT ALL ON TABLE public.counter_customers TO service_role;
CREATE POLICY "CounterCustomers: admin read" ON public.counter_customers
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.counter_customers
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.counter_customers AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_counter_customers_guard_store_id BEFORE UPDATE ON public.counter_customers
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_counter_customers_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.counter_customers
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
