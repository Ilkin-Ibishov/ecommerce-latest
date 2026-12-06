-- T2: store-context helpers for RLS (docs/design-notes/multi-tenancy-t2.md §3).
-- Additive: public.is_admin() stays until every policy has moved to is_store_admin(store_id).
--
-- current_store_id() answers "which store is this request for?", by the caller's JWT role:
--   store_api     -> the signed `store_id` claim (minted by the API, short-lived)
--   authenticated -> users.store_id of auth.uid(); a forged header or claim has no effect
--   anon          -> the `x-store-id` request header (untrusted; reaches only public rows)
--   anything else (service_role, no JWT) -> NULL, so a policy never matches.
-- Malformed values give NULL, never an error.

CREATE FUNCTION public.jwt_store_id()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  select case
    when c.v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then c.v::uuid
  end
  from (
    select (nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'store_id' as v
  ) c
$$;

CREATE FUNCTION public.header_store_id()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  select case
    when h.v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then h.v::uuid
  end
  from (
    select (nullif(current_setting('request.headers', true), '')::jsonb) ->> 'x-store-id' as v
  ) h
$$;

CREATE FUNCTION public.current_store_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select case r.role
    when 'store_api' then public.jwt_store_id()
    when 'authenticated' then (select u.store_id from public.users u where u.id = auth.uid())
    when 'anon' then public.header_store_id()
  end
  from (
    select coalesce((nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'role', 'anon') as role
  ) r
$$;

CREATE FUNCTION public.is_store_admin(p_store_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select exists (
    select 1 from public.users u
    where u.id = auth.uid() and u.role = 'admin' and u.store_id = p_store_id
  )
$$;

REVOKE ALL ON FUNCTION public.jwt_store_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.header_store_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.current_store_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_store_admin(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.jwt_store_id() TO anon, authenticated, store_api, service_role;
GRANT EXECUTE ON FUNCTION public.header_store_id() TO anon, authenticated, store_api, service_role;
GRANT EXECUTE ON FUNCTION public.current_store_id() TO anon, authenticated, store_api, service_role;
GRANT EXECUTE ON FUNCTION public.is_store_admin(uuid) TO anon, authenticated, store_api, service_role;
