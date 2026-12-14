-- Code pumping limits (design note password-sign-in.md, case 1). Every code sent is logged in
-- otp_send_log, because otp_requests rows are deleted when a code is used and so under-count. On top of
-- the 60 s cooldown and the hourly cap per (store, phone): a daily cap per (store, phone) and a daily cap
-- per store, which protects the store's WhatsApp number from a ban and its messaging cost.
-- Log rows older than two days are deleted as the store sends. Applies to an empty database and to one
-- with codes: the log starts empty, so today's earlier codes do not count towards the new daily caps.
CREATE TABLE public.otp_send_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  phone text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX otp_send_log_store_phone_idx ON public.otp_send_log (store_id, phone, created_at DESC);
CREATE INDEX otp_send_log_store_created_idx ON public.otp_send_log (store_id, created_at DESC);

ALTER TABLE public.otp_send_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.otp_send_log FROM PUBLIC, anon, authenticated, store_api;
GRANT ALL ON TABLE public.otp_send_log TO service_role;

CREATE TRIGGER trg_otp_send_log_guard_store_id BEFORE UPDATE ON public.otp_send_log
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_otp_send_log_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.otp_send_log
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

-- Latest definition (20261207000700) with two caps added; the hourly count now reads the log.
DROP FUNCTION public.request_otp_code(uuid, text, text, integer, integer, integer);

CREATE FUNCTION public.request_otp_code(
  p_store_id uuid,
  p_phone text,
  p_code_hash text,
  p_ttl_minutes integer DEFAULT 10,
  p_cooldown_seconds integer DEFAULT 60,
  p_max_per_hour integer DEFAULT 5,
  p_max_per_day integer DEFAULT 10,
  p_store_max_per_day integer DEFAULT 300
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_hour_count integer;
  v_day_count integer;
  v_store_count integer;
  v_latest_created timestamptz;
BEGIN
  IF p_store_id IS NULL OR p_phone IS NULL OR btrim(p_phone) = '' OR p_code_hash IS NULL OR btrim(p_code_hash) = '' THEN
    RAISE EXCEPTION 'Store, phone and code_hash are required' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('otp:' || p_store_id::text || ':' || p_phone));

  DELETE FROM public.otp_send_log AS l
  WHERE l.store_id = p_store_id AND l.created_at < now() - interval '2 days';

  SELECT COUNT(*) FILTER (WHERE l.created_at >= now() - interval '1 hour')::integer,
         COUNT(*)::integer,
         MAX(l.created_at)
  INTO v_hour_count, v_day_count, v_latest_created
  FROM public.otp_send_log AS l
  WHERE l.store_id = p_store_id
    AND l.phone = p_phone
    AND l.created_at >= now() - interval '1 day';

  IF v_latest_created IS NOT NULL AND v_latest_created > now() - make_interval(secs => p_cooldown_seconds) THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'cooldown');
  END IF;

  IF v_hour_count >= p_max_per_hour THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'rate_limit_hour');
  END IF;

  IF v_day_count >= p_max_per_day THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'rate_limit_day');
  END IF;

  SELECT COUNT(*)::integer INTO v_store_count
  FROM public.otp_send_log AS l
  WHERE l.store_id = p_store_id AND l.created_at >= now() - interval '1 day';

  IF v_store_count >= p_store_max_per_day THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'store_daily_cap');
  END IF;

  INSERT INTO public.otp_send_log (store_id, phone) VALUES (p_store_id, p_phone);
  INSERT INTO public.otp_requests (store_id, phone, code_hash, expires_at, attempts)
  VALUES (p_store_id, p_phone, p_code_hash, now() + make_interval(mins => p_ttl_minutes), 0);

  RETURN jsonb_build_object('allowed', true);
END;
$$;

REVOKE ALL ON FUNCTION public.request_otp_code(uuid, text, text, integer, integer, integer, integer, integer) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.request_otp_code(uuid, text, text, integer, integer, integer, integer, integer) TO service_role;
