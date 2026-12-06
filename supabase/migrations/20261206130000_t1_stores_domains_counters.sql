-- Shared Multi-Tenancy T1 (1/4): stores, store_domains, store_counters,
-- immutable store_id guard trigger, and per-store atomic counter helper.
-- Design note: docs/design-notes/shared-multi-tenancy-t1.md

CREATE TABLE public.stores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('provisioning', 'active', 'suspended', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.stores ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.stores FROM anon, authenticated;
GRANT ALL ON TABLE public.stores TO service_role;

CREATE POLICY "Stores: service_role all"
  ON public.stores
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE TABLE public.store_domains (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  hostname text NOT NULL,
  is_primary boolean NOT NULL DEFAULT false,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_store_domains_hostname_lower
  ON public.store_domains USING btree (lower(hostname));

ALTER TABLE public.store_domains ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.store_domains FROM anon, authenticated;
GRANT ALL ON TABLE public.store_domains TO service_role;

CREATE POLICY "StoreDomains: service_role all"
  ON public.store_domains
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE TABLE public.store_counters (
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  counter_key text NOT NULL,
  last_value bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (store_id, counter_key)
);

ALTER TABLE public.store_counters ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.store_counters FROM anon, authenticated;
GRANT ALL ON TABLE public.store_counters TO service_role;

CREATE POLICY "StoreCounters: service_role all"
  ON public.store_counters
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Deterministic default store for existing single-store data and T1-T2 compatibility.
INSERT INTO public.stores (id, slug, status)
VALUES ('00000000-0000-4000-8000-000000000001', 'default', 'active')
ON CONFLICT (id) DO NOTHING;

-- Shared BEFORE UPDATE trigger function refusing any change to store_id.
CREATE OR REPLACE FUNCTION public.trg_guard_store_id_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF NEW.store_id IS DISTINCT FROM OLD.store_id THEN
    RAISE EXCEPTION 'Changing store_id is forbidden (table %, old %, new %)',
      TG_TABLE_NAME, OLD.store_id, NEW.store_id
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_store_domains_guard_store_id
  BEFORE UPDATE ON public.store_domains
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_store_id_immutable();

CREATE TRIGGER trg_store_counters_guard_store_id
  BEFORE UPDATE ON public.store_counters
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_store_id_immutable();

-- Per-store atomic counter (replaces global counter_sale_number_seq in T2).
CREATE OR REPLACE FUNCTION public.next_store_counter(
  p_store_id uuid,
  p_counter_key text
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_next bigint;
BEGIN
  IF p_store_id IS NULL OR p_counter_key IS NULL OR btrim(p_counter_key) = '' THEN
    RAISE EXCEPTION 'store_id and counter_key are required' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.store_counters (store_id, counter_key, last_value)
  VALUES (p_store_id, p_counter_key, 1)
  ON CONFLICT (store_id, counter_key)
  DO UPDATE SET last_value = public.store_counters.last_value + 1
  RETURNING last_value INTO v_next;

  RETURN v_next;
END;
$$;

REVOKE ALL ON FUNCTION public.next_store_counter(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_store_counter(uuid, text) TO service_role;
