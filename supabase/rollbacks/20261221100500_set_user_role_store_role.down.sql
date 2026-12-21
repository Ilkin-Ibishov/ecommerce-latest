-- Rollback of 20261221100500_set_user_role_store_role.sql (#537). Not applied by any tool.
-- Restores the 3-argument set_user_role of 20261217100100_s16_rpc_store_asserts.sql with its grants.
DROP FUNCTION public.set_user_role(uuid, uuid, text, uuid);
CREATE FUNCTION public.set_user_role(p_actor uuid, p_user uuid, p_role text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_old_role text;
  v_store uuid;
BEGIN
  PERFORM public.assert_row_in_store('users', p_user);
  PERFORM public.assert_row_in_store('users', p_actor);
  IF p_role IS NULL OR p_role NOT IN ('customer', 'staff', 'courier', 'admin') THEN
    RAISE EXCEPTION 'Unknown role' USING ERRCODE = 'ST045';
  END IF;

  SELECT role, store_id INTO v_old_role, v_store
  FROM public.users
  WHERE id = p_user
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found' USING ERRCODE = 'ST041';
  END IF;

  IF v_old_role = p_role THEN
    RETURN v_old_role;
  END IF;

  IF v_old_role = 'admin' THEN
    RAISE EXCEPTION 'The owner role cannot be changed here' USING ERRCODE = 'ST043';
  END IF;

  IF p_role = 'admin' THEN
    PERFORM pg_advisory_xact_lock(hashtext('users.owner:' || coalesce(v_store::text, '')));
    IF EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.role = 'admin' AND u.id <> p_user AND u.store_id IS NOT DISTINCT FROM v_store
    ) THEN
      RAISE EXCEPTION 'This store already has an owner' USING ERRCODE = 'ST044';
    END IF;
  END IF;

  UPDATE public.users
  SET role = p_role
  WHERE id = p_user;

  INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
  VALUES (
    v_store,
    p_actor,
    'change_user_role',
    'user',
    p_user,
    jsonb_build_object('old_role', v_old_role, 'new_role', p_role)
  );

  RETURN v_old_role;
END;
$function$;
REVOKE ALL ON FUNCTION public.set_user_role(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_user_role(uuid, uuid, text) TO service_role, store_api;
