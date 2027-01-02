-- #959 (docs/design-notes/earn-02.md): a seller is staff or admin of the same store.
-- users.role has no active flag: set_user_role removes a member by setting role = 'customer'.
-- A courier or a customer is refused with ST183.
-- Applies to an empty database and to one with rows: a new function only.
-- Rollback: supabase/rollbacks/20270102130100_earn_require_seller.down.sql

CREATE FUNCTION public.earn_require_seller(p_store uuid, p_user uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $function$
BEGIN
  IF p_user IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.users AS u
    WHERE u.id = p_user AND u.store_id = p_store AND u.role IN ('staff', 'admin')
  ) THEN
    RAISE EXCEPTION 'A seller is a staff member or the owner of this store' USING ERRCODE = 'ST183';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.earn_require_seller(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.earn_require_seller(uuid, uuid) TO service_role, store_api;
