-- Phone and password sign-in (design note password-sign-in.md): one password hash per user.
-- Only the API (service_role) reads or writes it: no client grants and no policies on purpose,
-- so the hash never reaches a browser, a store_api token or an export. Auth users stay passwordless.
-- Applies to an empty database and to one with users: nothing is backfilled (no user has a password yet).
CREATE TABLE public.user_passwords (
  user_id uuid PRIMARY KEY,
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  password_hash text NOT NULL CHECK (password_hash LIKE 'scrypt$%'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_passwords_user_fkey FOREIGN KEY (store_id, user_id)
    REFERENCES public.users(store_id, id) ON DELETE CASCADE
);

ALTER TABLE public.user_passwords ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_passwords FROM PUBLIC, anon, authenticated, store_api;
GRANT ALL ON TABLE public.user_passwords TO service_role;

CREATE TRIGGER trg_user_passwords_guard_store_id BEFORE UPDATE ON public.user_passwords
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_user_passwords_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.user_passwords
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

COMMENT ON TABLE public.user_passwords IS
  'scrypt password hash per user (API only). No policies: anon, authenticated and store_api have no access.';
