-- S16 launch gate, isolation review finding A2 (account taken over before its first sign-in).
-- OTP sign-in, staff creation and bootstrap adopt an existing Auth user found by the store's internal address
-- (<digits>.<store id>@phoneauth.internal) when createUser says it exists. Anyone holding the public anon key can
-- create an Auth user with any address and a password if the project allows email sign-up. Such a user was adopted
-- on the phone's first sign-in, and its creator could then sign in with the password as that customer or staff.
-- Only the server writes app_metadata, and it always writes the store id there. The lookup now returns a user only
-- when app_metadata names the same store as the address, so a self-made Auth user is never adopted: sign-in then
-- fails (500, logged) instead of handing over the account. Source: 20261207000700_per_store_auth_otp.sql; same
-- signature and grants. No rows change.
CREATE OR REPLACE FUNCTION public.find_auth_user_id_by_email(p_email text)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.id
  FROM auth.users AS u
  WHERE lower(u.email) = lower(btrim(p_email))
    AND (u.raw_app_meta_data ->> 'store_id') IS NOT NULL
    AND lower(u.raw_app_meta_data ->> 'store_id')
        = split_part(split_part(lower(u.email), '@', 1), '.', 2)
  LIMIT 1;
$$;
