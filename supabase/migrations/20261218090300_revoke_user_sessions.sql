-- Ends every session of one user (design note password-sign-in.md, "Ending sessions"). Deleting the
-- auth.sessions rows removes their refresh tokens (FK cascade); Auth then refuses the access token at the
-- API's next getUser check. Used after a password reset, an owner reset of a seller and a staff removal.
CREATE FUNCTION public.revoke_user_sessions(p_user_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count integer;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'user_id is required' USING ERRCODE = '22023';
  END IF;
  DELETE FROM auth.sessions AS s WHERE s.user_id = p_user_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.revoke_user_sessions(uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.revoke_user_sessions(uuid) TO service_role;
