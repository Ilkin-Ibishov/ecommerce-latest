-- IP block for code abuse (Ilkin, 2026-12-14: an IP that asks for more than 20 codes in a day is blocked; he
-- unblocks it from his admin page after v1). Design note password-sign-in.md, case 1.
-- Every code request is logged with its IP; the count runs across all stores, so it holds across API instances
-- and across shops. The 21st code in 24 hours blocks the IP until someone unblocks it. A blocked IP cannot ask
-- for a code, check a code or sign in with a password; the shop windows and signed-in users keep working.
-- Each row keeps store_id of the store where it happened (store_id on every row); the check reads all stores.
-- Applies to an empty database and to one with data: both tables start empty.
CREATE TABLE public.otp_ip_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  ip text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX otp_ip_log_ip_created_idx ON public.otp_ip_log (ip, created_at DESC);
CREATE INDEX otp_ip_log_store_idx ON public.otp_ip_log (store_id);

-- One row per block. Unblocking sets unblocked_at, so the rows stay as the record of every block.
CREATE TABLE public.auth_ip_blocks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  ip text NOT NULL,
  codes_24h integer NOT NULL,
  blocked_at timestamptz NOT NULL DEFAULT now(),
  unblocked_at timestamptz,
  unblocked_by uuid
);

CREATE UNIQUE INDEX auth_ip_blocks_active_ip_idx ON public.auth_ip_blocks (ip) WHERE unblocked_at IS NULL;
CREATE INDEX auth_ip_blocks_store_idx ON public.auth_ip_blocks (store_id, blocked_at DESC);

ALTER TABLE public.otp_ip_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_ip_blocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.otp_ip_log FROM PUBLIC, anon, authenticated, store_api;
REVOKE ALL ON TABLE public.auth_ip_blocks FROM PUBLIC, anon, authenticated, store_api;
GRANT ALL ON TABLE public.otp_ip_log TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.auth_ip_blocks TO service_role;

CREATE TRIGGER trg_otp_ip_log_guard_store_id BEFORE UPDATE ON public.otp_ip_log
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_otp_ip_log_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.otp_ip_log
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
CREATE TRIGGER trg_auth_ip_blocks_guard_store_id BEFORE UPDATE ON public.auth_ip_blocks
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_auth_ip_blocks_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.auth_ip_blocks
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

-- True while the IP has a block that nobody lifted.
CREATE FUNCTION public.auth_ip_blocked(p_ip text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.auth_ip_blocks AS b WHERE b.ip = p_ip AND b.unblocked_at IS NULL);
$$;

-- Counts one code request for the IP. Returns allowed false when the IP is blocked, and blocks it (blocked true)
-- when this request would be number p_max + 1 in 24 hours. A refused request is not logged.
CREATE FUNCTION public.otp_ip_gate(p_store_id uuid, p_ip text, p_max integer DEFAULT 20)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count integer;
BEGIN
  IF p_store_id IS NULL OR p_ip IS NULL OR btrim(p_ip) = '' OR p_max IS NULL OR p_max < 1 THEN
    RAISE EXCEPTION 'Store, ip and a positive limit are required' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('otp_ip:' || p_ip));

  IF EXISTS (SELECT 1 FROM public.auth_ip_blocks AS b WHERE b.ip = p_ip AND b.unblocked_at IS NULL) THEN
    RETURN jsonb_build_object('allowed', false, 'blocked', false);
  END IF;

  DELETE FROM public.otp_ip_log AS l WHERE l.ip = p_ip AND l.created_at < now() - interval '2 days';

  SELECT COUNT(*)::integer INTO v_count
  FROM public.otp_ip_log AS l
  WHERE l.ip = p_ip AND l.created_at >= now() - interval '1 day';

  IF v_count >= p_max THEN
    INSERT INTO public.auth_ip_blocks (store_id, ip, codes_24h) VALUES (p_store_id, p_ip, v_count + 1);
    RETURN jsonb_build_object('allowed', false, 'blocked', true);
  END IF;

  INSERT INTO public.otp_ip_log (store_id, ip) VALUES (p_store_id, p_ip);
  RETURN jsonb_build_object('allowed', true, 'blocked', false);
END;
$$;

REVOKE ALL ON FUNCTION public.auth_ip_blocked(text) FROM PUBLIC, anon, authenticated, store_api;
REVOKE ALL ON FUNCTION public.otp_ip_gate(uuid, text, integer) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.auth_ip_blocked(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.otp_ip_gate(uuid, text, integer) TO service_role;
