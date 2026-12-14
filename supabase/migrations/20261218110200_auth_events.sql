-- Sign-in audit log (design note password-sign-in.md): sign-ins, failures, delays, password set and
-- reset, owner resets of a seller, ended sessions, IP blocks. API only for now: no client grants, no policies.
-- An owner screen and a retention purge come after v1.
CREATE TABLE public.auth_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  user_id uuid,
  actor_id uuid,
  event text NOT NULL CHECK (event IN (
    'password_login_ok', 'password_login_failed', 'password_login_throttled', 'password_set',
    'password_reset', 'otp_login', 'staff_password_reset', 'sessions_revoked', 'ip_blocked')),
  ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX auth_events_store_created_idx ON public.auth_events (store_id, created_at DESC);
CREATE INDEX auth_events_user_idx ON public.auth_events (user_id) WHERE user_id IS NOT NULL;

ALTER TABLE public.auth_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.auth_events FROM PUBLIC, anon, authenticated, store_api;
GRANT SELECT, INSERT ON TABLE public.auth_events TO service_role;

CREATE TRIGGER trg_auth_events_guard_store_id BEFORE UPDATE ON public.auth_events
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_auth_events_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.auth_events
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
