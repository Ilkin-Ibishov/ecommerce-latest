-- S15 (#325): the plan limits in force for a store, written by the API from its plan state before each create
-- that a limit covers. The database checks new products and staff seats against these numbers under a per-store
-- lock (next two migrations), so two creates at the same moment cannot both take the last place.
-- NULL means no limit; a store with no row has no limit. Platform data: only the API (service_role) writes it.
-- Applies to an empty database and to one with rows: the table is new and starts empty.

CREATE TABLE public.store_plan_limits (
  store_id uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE,
  products integer CHECK (products IS NULL OR products >= 0),
  staff integer CHECK (staff IS NULL OR staff >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.store_plan_limits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.store_plan_limits FROM anon, authenticated;
GRANT ALL ON TABLE public.store_plan_limits TO service_role;

CREATE POLICY "StorePlanLimits: service_role all"
  ON public.store_plan_limits
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE TRIGGER trg_store_plan_limits_guard_store_id
  BEFORE UPDATE ON public.store_plan_limits
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_store_id_immutable();

CREATE TRIGGER trg_store_plan_limits_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.store_plan_limits
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
