-- Platform sign-up: one row per self-serve store reservation (reserve now, admin later).
-- Design note: docs/design-notes/platform-landing-signup.md §3. No users row, no admin role is created.

CREATE TABLE public.store_signups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  phone text NOT NULL,
  owner_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_store_signups_phone ON public.store_signups (phone);
CREATE INDEX idx_store_signups_store_id ON public.store_signups (store_id);

ALTER TABLE public.store_signups ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.store_signups FROM anon, authenticated;
GRANT ALL ON TABLE public.store_signups TO service_role;

CREATE POLICY "StoreSignups: service_role all"
  ON public.store_signups
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE TRIGGER trg_store_signups_guard_store_id
  BEFORE UPDATE ON public.store_signups
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_store_id_immutable();
