-- S6 till payments (design note §1.5, rules §2 and §5): the owner's till limits, one row per store, written by the API
-- on the owner's save (audited with old and new values). A store without a row uses the defaults, read through
-- counter_settings_effective(). Not on site_settings, which anyone may read. Starts empty: the same on an empty
-- database and on one with rows (every store reads the defaults until its owner saves).
CREATE TABLE public.counter_settings (
  store_id uuid PRIMARY KEY DEFAULT public.default_store_id() REFERENCES public.stores(id),
  discount_limit_pct numeric(5,2) NOT NULL DEFAULT 10 CHECK (discount_limit_pct BETWEEN 0 AND 30),
  allow_above_list boolean NOT NULL DEFAULT true,
  above_list_max_pct numeric(6,2) CHECK (above_list_max_pct IS NULL OR above_list_max_pct >= 0),
  debt_default_limit numeric(12,2) NOT NULL DEFAULT 100 CHECK (debt_default_limit >= 0),
  debt_overdue_days integer NOT NULL DEFAULT 30 CHECK (debt_overdue_days BETWEEN 1 AND 3650),
  debt_cap_enabled boolean NOT NULL DEFAULT true,
  debt_cap_amount numeric(12,2) NOT NULL DEFAULT 1000 CHECK (debt_cap_amount >= 0),
  card_to_card_label text CHECK (card_to_card_label IS NULL OR char_length(card_to_card_label) <= 80),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT counter_settings_updated_by_fkey FOREIGN KEY (store_id, updated_by)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_counter_settings_updated_by ON public.counter_settings (store_id, updated_by);

ALTER TABLE public.counter_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.counter_settings FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.counter_settings TO authenticated, store_api;
GRANT ALL ON TABLE public.counter_settings TO service_role;
CREATE POLICY "CounterSettings: admin read" ON public.counter_settings
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.counter_settings
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.counter_settings AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_counter_settings_guard_store_id BEFORE UPDATE ON public.counter_settings
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_counter_settings_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.counter_settings
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

-- The store's settings, or the defaults when the owner never saved. STABLE; reads one row by primary key.
CREATE FUNCTION public.counter_settings_effective(p_store_id uuid)
RETURNS public.counter_settings
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT s.* FROM (
    SELECT cs.* FROM public.counter_settings cs WHERE cs.store_id = p_store_id
    UNION ALL
    SELECT p_store_id, 10, true, NULL, 100, 30, true, 1000, NULL, NULL, now()
    WHERE NOT EXISTS (SELECT 1 FROM public.counter_settings cs2 WHERE cs2.store_id = p_store_id)
  ) s
  -- Only the caller's own store (the request's store): another store's id reads nothing.
  WHERE p_store_id = public.default_store_id()
$function$;
REVOKE ALL ON FUNCTION public.counter_settings_effective(uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.counter_settings_effective(uuid) TO service_role;
