-- Wrong-password delay per (store, phone), kept whether or not the phone has an account, so the
-- delay itself tells nobody which phones are registered (design note password-sign-in.md, cases 4 and 5).
-- After 5 wrong passwords in a row the phone waits 15 minutes, then 30, then 60. A good sign-in or a
-- code reset clears it. A delay, never a hard lock: the code flow always works.
CREATE TABLE public.password_login_throttle (
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  phone text NOT NULL,
  failed_count integer NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  blocked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (store_id, phone)
);

ALTER TABLE public.password_login_throttle ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.password_login_throttle FROM PUBLIC, anon, authenticated, store_api;
GRANT ALL ON TABLE public.password_login_throttle TO service_role;

CREATE TRIGGER trg_password_login_throttle_guard_store_id BEFORE UPDATE ON public.password_login_throttle
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_password_login_throttle_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.password_login_throttle
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

-- The time the phone may try again, or NULL when it may try now.
CREATE FUNCTION public.password_login_blocked_until(p_store_id uuid, p_phone text)
RETURNS timestamptz
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT t.blocked_until FROM public.password_login_throttle AS t
  WHERE t.store_id = p_store_id AND t.phone = p_phone AND t.blocked_until > now();
$$;

-- Records one sign-in result. p_ok clears the row; a failure counts and, from the 5th failure in a row,
-- sets the wait. Failures older than a day start a new count. Returns the new wait end, or NULL.
CREATE FUNCTION public.password_login_record(p_store_id uuid, p_phone text, p_ok boolean)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count integer;
  v_until timestamptz;
BEGIN
  IF p_store_id IS NULL OR p_phone IS NULL OR btrim(p_phone) = '' THEN
    RAISE EXCEPTION 'Store and phone are required' USING ERRCODE = '22023';
  END IF;
  IF p_ok THEN
    DELETE FROM public.password_login_throttle AS t WHERE t.store_id = p_store_id AND t.phone = p_phone;
    RETURN NULL;
  END IF;

  INSERT INTO public.password_login_throttle AS t (store_id, phone, failed_count, updated_at)
  VALUES (p_store_id, p_phone, 1, now())
  ON CONFLICT (store_id, phone) DO UPDATE
    SET failed_count = CASE WHEN t.updated_at < now() - interval '1 day' THEN 1 ELSE t.failed_count + 1 END,
        updated_at = now()
  RETURNING t.failed_count INTO v_count;

  IF v_count >= 5 THEN
    v_until := now() + CASE WHEN v_count = 5 THEN interval '15 minutes'
                            WHEN v_count = 6 THEN interval '30 minutes'
                            ELSE interval '60 minutes' END;
    UPDATE public.password_login_throttle AS t SET blocked_until = v_until
    WHERE t.store_id = p_store_id AND t.phone = p_phone;
  END IF;
  RETURN v_until;
END;
$$;

REVOKE ALL ON FUNCTION public.password_login_blocked_until(uuid, text) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.password_login_blocked_until(uuid, text) TO service_role;
REVOKE ALL ON FUNCTION public.password_login_record(uuid, text, boolean) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.password_login_record(uuid, text, boolean) TO service_role;
