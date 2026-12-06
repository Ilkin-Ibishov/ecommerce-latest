-- Per-store sign-in (design note per-store-auth-whatsapp.md, slice 1).
-- 1. handle_new_user takes the store from raw_app_meta_data, which only the server can write.
--    Transitional: with no store in app metadata the column default (first store) still applies,
--    until every createUser caller passes store_id; then this branch becomes a refusal.
-- 2. OTP RPCs take the store; codes, attempts and cooldowns are per (store, phone).
-- 3. find_auth_user_id_by_email replaces the phone lookup for per-store Auth users.
CREATE OR REPLACE FUNCTION public.handle_new_user()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, extensions, pg_temp
  AS $function$
declare
  v_store uuid;
begin
  begin
    v_store := nullif(new.raw_app_meta_data->>'store_id', '')::uuid;
  exception when invalid_text_representation then
    raise exception 'invalid store_id in app metadata';
  end;

  if v_store is not null and not exists (select 1 from public.stores where id = v_store) then
    raise exception 'unknown store_id in app metadata';
  end if;

  if v_store is null then
    insert into public.users (id, phone, email, full_name, role)
    values (new.id, new.phone, new.email, new.raw_user_meta_data->>'full_name', 'customer')
    on conflict (id) do nothing;
  else
    insert into public.users (id, store_id, phone, email, full_name, role)
    values (new.id, v_store, new.phone, new.email, new.raw_user_meta_data->>'full_name', 'customer')
    on conflict (id) do nothing;
  end if;
  return new;
end;
$function$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

CREATE INDEX otp_requests_store_phone_idx
  ON public.otp_requests (store_id, phone, created_at DESC);

DROP FUNCTION public.request_otp_code(text, text, integer, integer, integer);
DROP FUNCTION public.consume_otp_attempt(text, text);

CREATE FUNCTION public.request_otp_code(
  p_store_id uuid,
  p_phone text,
  p_code_hash text,
  p_ttl_minutes integer DEFAULT 10,
  p_cooldown_seconds integer DEFAULT 60,
  p_max_per_hour integer DEFAULT 5
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_recent_count integer;
  v_latest_created timestamptz;
BEGIN
  IF p_store_id IS NULL OR p_phone IS NULL OR btrim(p_phone) = '' OR p_code_hash IS NULL OR btrim(p_code_hash) = '' THEN
    RAISE EXCEPTION 'Store, phone and code_hash are required' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('otp:' || p_store_id::text || ':' || p_phone));

  SELECT COUNT(*)::integer, MAX(r.created_at)
  INTO v_recent_count, v_latest_created
  FROM public.otp_requests AS r
  WHERE r.store_id = p_store_id
    AND r.phone = p_phone
    AND r.created_at >= now() - interval '1 hour';

  IF v_recent_count >= p_max_per_hour THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'rate_limit_hour');
  END IF;

  IF v_latest_created IS NOT NULL AND v_latest_created > now() - make_interval(secs => p_cooldown_seconds) THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'cooldown');
  END IF;

  INSERT INTO public.otp_requests (store_id, phone, code_hash, expires_at, attempts)
  VALUES (p_store_id, p_phone, p_code_hash, now() + make_interval(mins => p_ttl_minutes), 0);

  RETURN jsonb_build_object('allowed', true);
END;
$$;

REVOKE ALL ON FUNCTION public.request_otp_code(uuid, text, text, integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_otp_code(uuid, text, text, integer, integer, integer) TO service_role;

CREATE FUNCTION public.consume_otp_attempt(
  p_store_id uuid,
  p_phone text,
  p_code_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.otp_requests%ROWTYPE;
BEGIN
  IF p_store_id IS NULL OR p_phone IS NULL OR btrim(p_phone) = '' OR p_code_hash IS NULL OR btrim(p_code_hash) = '' THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'not_found_or_expired');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('otp:' || p_store_id::text || ':' || p_phone));

  SELECT *
  INTO v_row
  FROM public.otp_requests AS r
  WHERE r.store_id = p_store_id
    AND r.phone = p_phone
    AND r.expires_at > now()
  ORDER BY r.created_at DESC, r.id DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'not_found_or_expired');
  END IF;

  IF v_row.attempts >= 5 THEN
    UPDATE public.otp_requests AS r
    SET code_hash = ''
    WHERE r.id = v_row.id
      AND r.code_hash <> '';
    RETURN jsonb_build_object('valid', false, 'reason', 'max_attempts');
  END IF;

  UPDATE public.otp_requests AS r
  SET attempts = r.attempts + 1
  WHERE r.id = v_row.id;

  IF v_row.code_hash <> '' AND v_row.code_hash = p_code_hash THEN
    DELETE FROM public.otp_requests AS r
    WHERE r.id = v_row.id;
    RETURN jsonb_build_object('valid', true);
  END IF;

  IF v_row.attempts + 1 >= 5 THEN
    UPDATE public.otp_requests AS r
    SET code_hash = ''
    WHERE r.id = v_row.id;
  END IF;

  RETURN jsonb_build_object('valid', false, 'reason', 'invalid_code');
END;
$$;

REVOKE ALL ON FUNCTION public.consume_otp_attempt(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_otp_attempt(uuid, text, text) TO service_role;

CREATE FUNCTION public.find_auth_user_id_by_email(p_email text)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.id FROM auth.users AS u WHERE lower(u.email) = lower(btrim(p_email)) LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.find_auth_user_id_by_email(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.find_auth_user_id_by_email(text) TO service_role;
