-- SHL-017: Direct service-role lookup of auth.users by phone, avoiding the 1000-user listUsers page cap.

CREATE OR REPLACE FUNCTION public.find_auth_user_id_by_phone(
  p_phone text
)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.id
  FROM auth.users AS u
  WHERE u.phone = regexp_replace(btrim(p_phone), '^\+', '')
     OR u.phone = '+' || regexp_replace(btrim(p_phone), '^\+', '')
  ORDER BY u.created_at ASC
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.find_auth_user_id_by_phone(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.find_auth_user_id_by_phone(text) TO service_role;
